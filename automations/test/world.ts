/// <reference lib="esnext.temporal" />
// What the plugin's server tests share: a real test server with the plugin and a faux model, a project to live in, its
// owner, and short ways to make and hold an automation.

import { readdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	type TestServerOptions,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import {
	type AutomationId,
	AutomationKind,
	FIRST_LIMITS,
	type LogRow,
	type RunRow,
	type SettingsInput,
} from "../contract.ts";
import { AutomationsStore } from "../store.ts";
import "./notifier.ts";

/** Sets the zone of the computer the tests see, as a system does: by a link into its zones, replaced in one step. */
export function travel(link: string, zone: string): void {
	rmSync(`${link}.new`, { force: true });
	symlinkSync(`../usr/share/zoneinfo/${zone}`, `${link}.new`);
	renameSync(`${link}.new`, link);
}

/** The plugin's folder. */
export const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A test's world (see the file's head); `t` changes when it restarts. */
export type World = {
	t: TestServer;
	readonly owner: PagePerson;
	readonly folder: FolderPath;
	readonly home: WorkspaceId;
	readonly model: ModelChoice;
	close(): Promise<void>;
};

/** Starts a world whose model answers `script`; `plugin`: another copy of the plugin. */
export async function world(
	script: readonly string[] = ["Done."],
	options: TestServerOptions = {},
	plugin = ROOT,
): Promise<World> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "automations-test-"))));
	const t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER], ...options }, context);
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const home = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input: { folder }, by }, ctx))
			.workspace;
	}, context);
	// A secret put before Pi's vault is made is refused: a person never comes that early.
	await t.host.root(async (ctx) => {
		const { thing: vault } = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: [...script] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const w: World = {
		t,
		owner,
		folder,
		home,
		model,
		close: async () => {
			await w.t.close(context);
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
	return (await w.t.client(who, context)).root(fn, context);
}

/** What a test gives of an automation's settings. */
export type SettingsOver = Partial<Omit<SettingsInput, "target">> & { target?: Partial<SettingsInput["target"]> };

/** Settings of an automation on the test's model, `change` over them. */
export function settings(w: World, change: SettingsOver): SettingsInput {
	return {
		description: "",
		source: { kind: "webhook", auth: "token", events: [] },
		prompt: "Do it.",
		limits: { ...FIRST_LIMITS, gapSeconds: 0 },
		...change,
		target: { session: "new", model: w.model, tools: "all", title: "", location: null, ...change.target },
	};
}

/** Makes an automation in `workspace` (the project) for the owner. */
export async function automation(
	w: World,
	change: SettingsOver,
	{ name = "Job", workspace = w.home, enabled = true } = {},
): Promise<AutomationId> {
	const by = { kind: "person", person: w.owner.person } as const;
	const input = { settings: settings(w, change), enabled };
	return asServer(
		w,
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), AutomationKind, { workspace, name, input, by }, ctx)).thing,
	);
}

/** Runs `fn` with automation `id` held by `who` (the owner) in `workspace` (the project). */
export function holding<T>(
	w: World,
	id: AutomationId,
	fn: (ref: Reference<typeof AutomationKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	{ who = w.owner as PiRoamPrincipal, workspace = w.home } = {},
): Promise<T> {
	return as(w, who, async (ctx) => fn(await ctx.get(AutomationKind.contract, { workspace, thing: id }), ctx));
}

/** Automation `id`'s runs as stored, the newest first. */
export function runsOf(w: World, id: AutomationId): Promise<readonly RunRow[]> {
	return asServer(
		w,
		async (ctx) => (await (await ctx.get(AutomationsStore, {})).runs.of.page({ automation: id }, 100, ctx)).items,
	);
}

/** Waits until automation `id`'s runs are as `done` wants them. */
export async function untilRuns(
	w: World,
	id: AutomationId,
	done: (runs: readonly RunRow[]) => boolean,
	ms = 30_000,
): Promise<readonly RunRow[]> {
	const end = Date.now() + ms;
	for (;;) {
		const runs = await runsOf(w, id);
		if (done(runs)) return runs;
		if (Date.now() > end) throw new Error(`the runs never came to it: ${JSON.stringify(runs)}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Automation `id`'s runs in the log, the newest first, those that rightly started nothing too. */
export function logOf(w: World, id: AutomationId): Promise<LogRow[]> {
	return asServer(w, async (ctx) => {
		const filter = { automation: id, ignored: true };
		const store = await ctx.get(AutomationsStore, {});
		return (await store.logPart({ of: [id], filter, timeZone: "UTC" }, ctx)).days.flatMap((day) =>
			[...day.runs].reverse(),
		);
	});
}

/** Waits until automation `id`'s runs in the log are as `done` wants them. */
export async function untilLog(
	w: World,
	id: AutomationId,
	done: (runs: readonly LogRow[]) => boolean,
	ms = 30_000,
): Promise<readonly LogRow[]> {
	const end = Date.now() + ms;
	for (;;) {
		const runs = await logOf(w, id);
		if (done(runs)) return runs;
		if (Date.now() > end) throw new Error(`the log never came to it: ${JSON.stringify(runs)}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Runs `change` on the stopped server's store; a table by the end of its name. */
export function onStore(w: World, change: (db: DatabaseSync, table: (name: string) => string) => void): void {
	const [file] = readdirSync(w.t.dataDir, { recursive: true, encoding: "utf8" }).filter((each) =>
		/(^|\/)(server|chord|store|roam)[^/]*\.(db|sqlite)$/.test(each),
	);
	const db = new DatabaseSync(join(w.t.dataDir, file!));
	const named = db.prepare("select name from sqlite_master where type = 'table' and name like ?");
	try {
		change(db, (name) => (named.get(`%automations%${name}`) as { name: string }).name);
	} finally {
		db.close();
	}
}

/** Restarts the server; `between` runs while it is stopped. */
export async function restart(w: World, between: () => void | Promise<void> = () => {}): Promise<void> {
	await w.t.stop(context);
	await between();
	w.t = await w.t.restart(context);
}

/** Runs `fn` with session `session`'s main conversation held by the owner. */
export function conversation<T>(
	w: World,
	session: SessionId,
	fn: (
		view: () => ConversationView | null,
		waitFor: (done: (view: ConversationView) => boolean) => Promise<void>,
	) => Promise<T>,
): Promise<T> {
	return as(w, w.owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent thing", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const read = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
		return fn(
			() => read.view.value as ConversationView | null,
			async (done) => {
				await until(
					read.view,
					(view) => view !== null && done(view as ConversationView),
					within("the conversation", ctx),
				);
			},
		);
	});
}

/** The texts of the assistant's answers in a view. */
export function answers(view: ConversationView | null): string[] {
	return (view?.entries ?? []).flatMap((entry: EntryRecord) => {
		const message = entry.model?.[0];
		if (entry.kind !== "pi.assistant" || message?.role !== "assistant") return [];
		return [message.content.map((part) => (part.type === "text" ? part.text : "")).join("")];
	});
}

/** The text the model read in entries of kind `kind`. */
export function inputs(view: ConversationView | null, kind: string): string[] {
	return (view?.entries ?? []).flatMap((entry: EntryRecord) => {
		const message = entry.model?.[0];
		if (entry.kind !== kind || message?.role !== "user" || typeof message.content === "string") return [];
		return [message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n")];
	});
}

/** A local date and time `ms` from now in `timeZone`, to the second. */
export function localIn(ms: number, timeZone: string): string {
	return Temporal.Instant.fromEpochMilliseconds(Date.now() + ms)
		.toZonedDateTimeISO(timeZone)
		.toPlainDateTime()
		.toString({ smallestUnit: "second" });
}
