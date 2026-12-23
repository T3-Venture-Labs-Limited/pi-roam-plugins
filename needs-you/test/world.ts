// What the server tests share: a real test server with the plugin and a stand-in model, its owner, chats whose agent
// says what the test wants, and short ways to look and wait. No fake here reaches his accounts: the world names the
// fakes before the server starts.

import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	type TestServerOptions,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { FAKES } from "../env.ts";
import { OwnInbox } from "../own.ts";
import type { Side } from "../sides.ts";

/** The plugin's folder. */
export const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The clock and the time zone the plugin sees; what is left out is real. */
export type Clock = { readonly now?: number; readonly zone?: string };

/** A test's world (see the file's head); `t` changes when it restarts. */
export type World = {
	t: TestServer;
	readonly owner: PagePerson;
	readonly folder: FolderPath;
	readonly home: WorkspaceId;
	/** Sets the clock and the time zone the plugin sees; nothing given: the real ones. */
	clock(at?: Clock): Promise<void>;
	close(): Promise<void>;
};

/** Starts a world. `env`: more variables naming fakes; `at`: the plugin's clock from the start. */
export async function world(
	options: TestServerOptions = {},
	env: Record<string, string> = {},
	at?: Clock,
): Promise<World> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "needs-you-test-"))));
	const clockFile = join(folder, "clock.json");
	const fakes: Record<string, string> = {
		// Nothing listens and nothing is there: a test that needs one names its fake.
		[FAKES.beeper]: "http://127.0.0.1:9",
		[FAKES.composio]: join(folder, "no-composio"),
		[FAKES.fnox]: join(folder, "no-fnox"),
		[FAKES.rules]: join(folder, "rules.md"),
		[FAKES.parallel]: join(folder, "no-parallel"),
		[FAKES.treg]: join(folder, "no-treg"),
		[FAKES.home]: join(folder, "home"),
		[FAKES.clock]: clockFile,
		...env,
	};
	const before = Object.fromEntries(Object.keys(fakes).map((name) => [name, process.env[name]]));
	Object.assign(process.env, fakes);
	if (at !== undefined) await writeFile(clockFile, JSON.stringify(at));
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER], ...options }, context);
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const home = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input: { folder }, by }, ctx))
			.workspace;
	}, context);
	const w: World = {
		t,
		owner,
		folder,
		home,
		clock: (at = {}) => writeFile(clockFile, JSON.stringify(at)),
		close: async () => {
			await w.t.close(context);
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
			await rm(folder, { recursive: true, force: true });
		},
	};
	return w;
}

/** Runs `fn` as the server. */
export function asServer<T>(w: World, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return w.t.host.root(fn, context);
}

/** Runs `fn` as `who`, over a link signed in as them. */
export async function as<T>(w: World, who: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const client = await w.t.client(who, context);
	try {
		return await client.root(fn, context);
	} finally {
		await client.close(context);
	}
}

/** Runs `fn` with the owner's object of Inbox `side`. */
export function inbox<T>(
	w: World,
	fn: (own: Reference<typeof OwnInbox>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	side: Side = "personal",
	who: PagePerson = w.owner,
): Promise<T> {
	return as(w, who, async (ctx) => fn(await ctx.get(OwnInbox, { side }), ctx));
}

/** Holds chat `session`'s main conversation as the owner. */
export function conversation<T>(
	w: World,
	session: SessionId,
	fn: (
		ref: Reference<typeof AgentConversation>,
		waitFor: (done: (view: ConversationView) => boolean) => Promise<ConversationView>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
): Promise<T> {
	return as(w, w.owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent thing", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const ref = await ctx.get(AgentConversation, { session, conversation: main });
		const read = withTicks(ref, "read")!;
		return fn(
			ref,
			async (done) =>
				(await until(
					read.view,
					(view) => view !== null && done(view as ConversationView),
					within("the conversation", ctx),
				)) as ConversationView,
			ctx,
		);
	});
}

/** The texts of what people and plugins wrote in a view, without the sender block. */
export function inputs(view: ConversationView): string[] {
	return view.entries.flatMap((entry: EntryRecord) => {
		const message = entry.model?.[0];
		if (message?.role !== "user" || typeof message.content === "string") return [];
		const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		return [text.replace(/<sender[^>]*\/?>(?:[\s\S]*?<\/sender>)?\s*/, "")];
	});
}

/** Waits until `done`. */
export async function eventually(done: () => boolean | Promise<boolean>, what: string, ms = 20_000): Promise<void> {
	const end = Date.now() + ms;
	while (!(await done())) {
		if (Date.now() > end) throw new Error(`never: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}
