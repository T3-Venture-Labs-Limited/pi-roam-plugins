// The whole way on a real server with real session workers and a stand-in model: an agent looks, asks, the owner saves,
// the agent is told and uses the secret in its shell; the value reaches the service and nothing else.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { SecretsToolsKind } from "../contract.ts";
import { OwnSecrets } from "../own.ts";
import { checkMachine, howTo } from "../tools.ts";
import { inEnvironment, type Scratch, scratch } from "./scratch.ts";
import { tracesOf } from "./traces.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const VALUE = "canary-4b1f77e0-agents-never-see";

let s: Scratch;
let restore: () => void;
let t: TestServer;
let folder: FolderPath;
let owner: PagePerson;
let pi: WorkspaceId;
let home: WorkspaceId;
/** A service on this machine, and what it was sent as authorization. */
let service: Server;
let sent: (string | undefined)[];

beforeEach(async () => {
	s = await scratch();
	restore = inEnvironment(s.env);
	folder = ids.folder(await mkdtemp(join(tmpdir(), "secrets-e2e-")));
	sent = [];
	service = createServer((request, response) => {
		sent.push(request.headers.authorization);
		response.end(`you sent ${request.headers.authorization}\n`);
	});
	await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	home = await project("Home");
});
afterEach(async () => {
	await t?.close(context);
	service.close();
	restore();
	await rm(folder, { recursive: true, force: true });
	await s.close();
});

const ask = (args: object) => `return await tools.superdao__secrets__tools__request(${JSON.stringify(args)});`;
const LOOK = "return await tools.superdao__secrets__tools__list({});";

/** The command the agents' example gives, for the test's own service. */
function example(name: string): string {
	const line = howTo(s.config).split("\n")[1]!;
	const { port } = service.address() as AddressInfo;
	return line.replaceAll("NAME", name).replace("https://api.example.com/me", `http://127.0.0.1:${port}/me`);
}

it("asks, is told, and uses a secret nobody but the owner and the service saw", async () => {
	const session = await sessionSaying([
		callAnswer("codemode", {
			code: ask({ name: "DEMO_KEY", why: "To make the pictures.", url: "https://example.com/keys" }),
		}),
		"Waiting.",
		callAnswer("bash", { command: `${example("DEMO_KEY")}; echo "left in my shell: [$DEMO_KEY]"` }),
		"Done.",
	]);
	await send(session);
	const request = await asked();
	const bob = await person(t, { name: "Bob", in: [home], role: "admin" }, context);
	await assert.rejects(as(bob, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: {} }, ctx)));
	await assert.rejects(as(bob, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx)));
	const shown = JSON.stringify(await as(owner, async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx)));
	assert.match(shown, /To make the pictures\./);
	assert.match(shown, /"replaces":false/);
	await as(owner, async (ctx) => {
		const save = { name: "DEMO_KEY", value: VALUE, description: "pictures", replace: false };
		assert.equal(await (await ctx.get(OwnSecrets, {})).save(save, ctx), "saved");
		await (await ctx.get(Request, { request })).answer!({ answer: {} }, ctx);
	});
	const view = await answer(session, "Done.");
	assert.deepEqual(sent, [`Bearer ${VALUE}`], "the service got the value");
	assert.match(lastResult(view), /you sent Bearer \[REDACTED\]/);
	assert.match(lastResult(view), /left in my shell: \[\]/);
	assert.doesNotMatch(JSON.stringify(view), new RegExp(VALUE));
	const { dataDir, stateDir } = await runtime();
	assert.deepEqual(await tracesOf(VALUE, dataDir), []);
	assert.deepEqual(await tracesOf(VALUE, stateDir), []);
	// What isn't secret is there, so the search looked where conversations are kept.
	assert.ok((await tracesOf("To make the pictures.", dataDir)).length > 0);
});

it("is told when the owner declines, and nothing is saved", async () => {
	const code = ask({ name: "DEMO_KEY", why: "For the demo." });
	const session = await sessionSaying([callAnswer("codemode", { code }), "Waiting.", "Done."]);
	await send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const view = await answer(session, "Done.");
	assert.match(JSON.stringify(view.entries.filter((entry) => entry.kind === "pi.things.request-status")), /declined/);
	assert.doesNotMatch(await s.text(), /DEMO_KEY/);
});

it("sees names, isn't given a card for a secret there is, and can ask for a new value", async () => {
	await s.fnox(["set", "-g", "DEMO_KEY", "--description=for the demo"], VALUE);
	const session = await sessionSaying([
		callAnswer("codemode", { code: LOOK }),
		callAnswer("codemode", { code: ask({ name: "DEMO_KEY", why: "Again." }) }),
		callAnswer("codemode", { code: ask({ name: "DEMO_KEY", why: "It was refused.", replace: true }) }),
		"Done.",
	]);
	const view = await send(session);
	const [look, again, replace] = results(view);
	assert.match(look!, /DEMO_KEY/);
	assert.match(look!, /for the demo/);
	assert.match(look!, /exec --redact --only NAME/);
	assert.doesNotMatch(look!, /SHARED|OTHER_/, "nothing of other profiles");
	assert.match(again!, /exists/);
	assert.match(replace!, /asked/);
	const waiting = await as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
	assert.equal(waiting, 1);
	const request = await asked();
	const shown = await as(owner, async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
	assert.match(JSON.stringify(shown), /"replaces":true/);
	assert.doesNotMatch(JSON.stringify(view), new RegExp(VALUE));
});

it("doesn't run the command when the value can't be read, nor with one left in the shell", async () => {
	await s.fnox(["set", "-g", "DEMO_KEY"], VALUE);
	await rename(s.key, `${s.key}.right`);
	execFileSync("age-keygen", ["-pq=false", "-o", s.key], { stdio: "pipe" });
	const command = `export DEMO_KEY=stale; ${example("DEMO_KEY")}; echo "exit $?"`;
	const view = await send(await sessionSaying([callAnswer("bash", { command }), "Done."]));
	assert.deepEqual(sent, []);
	assert.match(lastResult(view), /exit [1-9]/);
});

it("has no tools where they are switched off, and has them elsewhere", async () => {
	await asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { disabled: ["list", "request"] } as never;
		await makeThing(await ctx.get(Things, {}), SecretsToolsKind, { workspace: home, name: "Off", input, by }, ctx);
	});
	const names = ["list", "request"].map((tool) => `typeof tools.superdao__secrets__tools__${tool}`);
	const code = `return [${names}].join();`;
	const off = await send(await sessionSaying([callAnswer("codemode", { code }), "Done."]));
	const elsewhere = await project("Elsewhere");
	const on = await send(await sessionSaying([callAnswer("codemode", { code }), "Done."], elsewhere));
	assert.match(lastResult(on), /function,function/);
	assert.doesNotMatch(lastResult(off), /function/);
});

it("refuses a conversation on another machine, or on none", () => {
	const here = "m1" as Parameters<typeof checkMachine>[1];
	const there = "m2" as typeof here;
	assert.doesNotThrow(() => checkMachine({ machine: here }, here));
	assert.throws(() => checkMachine({ machine: there }, here), /only be used on this Pi's own machine/);
	assert.throws(() => checkMachine(undefined, here), /only be used on this Pi's own machine/);
});

/** A project in the tests' folder. */
function project(name: string): Promise<WorkspaceId> {
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			Project,
			{ workspace: pi, name, input: { folder }, by },
			ctx,
		);
		return made.workspace;
	});
}

/** A session at `place` whose model answers by `script`. */
async function sessionSaying(
	script: Parameters<typeof testModelProvider>[1]["script"],
	place = home,
): Promise<SessionId> {
	const provider = await testModelProvider(t, { workspace: place, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const at = { workspace: place, name: "Errands", input: { model }, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, at, ctx)).workspace);
	});
}

/** Sends the owner's word to `session` and waits for the agent's first plain answer. */
async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answer(session, "Done.", "Waiting.");
}

/** Waits until the agent said one of `words`; the conversation's window then. */
function answer(session: SessionId, ...words: string[]): Promise<ConversationView> {
	const said = (view: ConversationView | null) =>
		view?.entries.some((entry) => entry.kind === "pi.assistant" && words.includes(textOf(entry))) ?? false;
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => said(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The request waiting in the owner's Inbox: waits for it. */
function asked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("the request", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** The texts of the window's tool results. */
function results(view: ConversationView): string[] {
	return view.entries
		.filter((entry) => entry.kind === "pi.tool-result")
		.map((entry) => {
			const message = (entry as EntryRecord).model?.[0];
			return message?.role === "toolResult"
				? message.content.map((part) => (part.type === "text" ? part.text : "")).join("")
				: "";
		});
}
const lastResult = (view: ConversationView) => results(view).at(-1) ?? "";

function textOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	return message?.role === "assistant"
		? message.content.map((part) => (part.type === "text" ? part.text : "")).join("")
		: "";
}

async function runtime() {
	return (await t.host.registry(ServerRuntime, context)).value;
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}
