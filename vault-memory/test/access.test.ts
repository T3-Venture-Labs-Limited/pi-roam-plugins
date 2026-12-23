// Whom the memory answers, on a real server with real workers: the Pi's owner and the runs he asks for, never a guest; and
// which folder says what project a chat belongs to.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type AskedBy, VaultAgent } from "../own.ts";
import { type Home, madeUpHome } from "./fakes.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LOOK = `try { return JSON.stringify(await tools.superdao__vault_memory__tools__look_up({ question: "thermostat Miwe October" })); } catch (error) { return "refused: " + error.message; }`;

let home: Home;
let t: TestServer;
let owner: PagePerson;
let ann: PagePerson;
let project: WorkspaceId;
let model: ModelChoice;
let machine: string;
beforeEach(async () => {
	home = await madeUpHome();
	home.write(
		"projects/bakery/docs/oven.md",
		"# Oven\n\nThe thermostat of the oven was replaced by Miwe in October.\n",
	);
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const folder = ids.folder(join(home.dir, "projects/bakery"));
		const pi = await things.pi({}, ctx);
		const made = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input: { folder }, by }, ctx);
		project = made.workspace;
		machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	}, context);
	// Ann may make chats of her own in the project, and write in the owner's there.
	ann = await person(t, { name: "Ann", in: [project], role: "editor" }, context);
	const script = [callAnswer("codemode", { code: LOOK }), "Done."];
	const provider = await testModelProvider(
		t,
		{ workspace: project, by: owner, script: [...script, ...script, ...script] },
		context,
	);
	model = { provider, model: ids.model("faux-1"), thinking: "off" };
});
afterEach(async () => {
	await t?.close(context);
	await home.close();
});

async function as<T>(who: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

/** A chat `who` makes in the project. */
const chat = (who: PagePerson): Promise<SessionId> =>
	t.host.root(async (ctx) => {
		const by = { kind: "person", person: who.person } as const;
		const input = { model };
		const things = await ctx.get(Things, {});
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: project, name: "Chat", input, by }, ctx))
				.workspace,
		);
	}, context);

/** What a chat's worker is told for a run asked by `askedBy` that works in `folder`. */
async function told(session: SessionId, askedBy: AskedBy, folder: string, on = machine) {
	return as({ kind: "worker", session }, async (ctx) => {
		const agent = await ctx.get(VaultAgent, { session });
		const ask = () => agent.tell({ folder: { path: folder, machine: on }, askedBy, said: null, had: [] }, ctx);
		// The switches reach a new chat a moment after it was made.
		for (let time = 0; time < 100; time++) {
			const answer = await ask();
			if (answer !== null) return answer;
			await new Promise((done) => setTimeout(done, 20));
		}
		return null;
	});
}
const by = (...people: PagePerson[]): AskedBy => ({ people: people.map((each) => each.person), sessions: [] });

it("tells the owner's runs, and nothing to a guest's or to one a guest had a hand in", async () => {
	const session = await chat(owner);
	const folder = join(home.dir, "projects/bakery");
	assert.match((await told(session, by(owner), folder))!.notes, /About Sam[\s\S]*opens at seven/);
	assert.equal(await told(session, by(ann), folder), null);
	assert.equal(await told(session, by(owner, ann), folder), null);
	// A run no person asked for counts as everyone's who may write there.
	assert.equal(await told(session, by(), folder), null);
});

it("changes the notes only for owners who wrote themselves", async () => {
	const session = await chat(owner);
	const folder = { path: join(home.dir, "projects/bakery"), machine };
	await told(session, by(owner), folder.path);
	const wish = { text: "Closed on Mondays.", note: "", always: false, replaces: "", beside: false };
	const wanted = (askedBy: AskedBy) =>
		as({ kind: "worker", session }, async (ctx) =>
			(await ctx.get(VaultAgent, { session })).remember({ folder, askedBy, ...wish }, ctx),
		);
	const other = await chat(owner);
	for (const askedBy of [
		by(ann),
		by(owner, ann),
		by(),
		{ ...by(owner), sessions: [other] },
		{ ...by(), sessions: [other] },
	])
		await assert.rejects(wanted(askedBy), (error) => isChordError(error, "forbidden"));
	assert.equal((await wanted(by(owner))).kind, "saved");
});

it("knows the project of a chat that works elsewhere, and no folder of another computer", async () => {
	const session = await chat(owner);
	mkdirSync(join(home.dir, "scratch"));
	home.write(
		"vault/Memory/Projects/Tea.md",
		'---\nfolders: ["~/projects/tea"]\n---\n## Always\n- Kettle. (you, 2026-12-01)\n',
	);
	mkdirSync(join(home.dir, "projects/tea"));
	assert.match((await told(session, by(owner), join(home.dir, "scratch")))!.notes, /Project: Bakery/);
	assert.match((await told(session, by(owner), join(home.dir, "projects/tea")))!.notes, /Project: Tea/);
	const away = (await told(session, by(owner), join(home.dir, "projects/tea"), "another-computer"))!.notes;
	assert.doesNotMatch(away, /Project: Tea/);
});

it("lets nobody but a chat's own worker in", async () => {
	const session = await chat(owner);
	const other = await chat(owner);
	for (const who of [owner, ann, { kind: "worker", session: other } as const])
		await assert.rejects(
			as(who, (ctx) => ctx.get(VaultAgent, { session })),
			(error) => isChordError(error, "forbidden"),
		);
});

it("looks documents up for the owner and refuses a guest, on a real chat", { timeout: 90_000 }, async () => {
	const own = await chat(owner);
	assert.match(await run(own, owner), /oven\.md|first time/);
	assert.match(await run(own, ann), /refused: vault-memory: the documents are the Pi's owner's/);
});

/** Everything said in the run `who` starts in `session`. */
async function run(session: SessionId, who: PagePerson): Promise<string> {
	return as(who, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent thing", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		const read = withTicks(feed, "read")!;
		const before = (read.view.value as ConversationView | null)?.entries.at(-1)?.id ?? 0;
		await withTicks(feed, "send")!.submit(
			{ parts: ["Which thermostat is in the oven?"], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
		const view = (await until(
			read.view,
			(now) =>
				(now as ConversationView | null)?.entries.some(
					({ id, kind, model: said }) =>
						id > before && kind === "pi.assistant" && JSON.stringify(said).includes("Done."),
				) === true,
			within("the answer", ctx),
		)) as ConversationView;
		return JSON.stringify(view.entries.filter(({ id }) => id > before));
	});
}
