// A job that ends after its call answered wakes the session that asked for it, in its real worker process: the session
// gets one message from Studio, its agent answers it, and an engine started anew in between tells it all the same.
import assert from "node:assert/strict";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { JobEndedEntry } from "../contract.ts";
import { eventually, type Studio, studioServer } from "./studio-server.ts";

let s: Studio;
afterEach(() => s?.close());

it("tells the session once, and its agent answers", async () => {
	s = await studioServer();
	const { promise, resolve: go } = Promise.withResolvers<void>();
	s.fake.hold(promise);
	const by = { kind: "person", person: s.owner.person } as const;
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "studio-wake-"))));
	const home = await s.t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input: { folder }, by }, ctx))
			.workspace;
	}, context);
	const code =
		'return (await tools.superdao__studio__studio__make({ op: "generate", prompt: "slow", run_in_background: true })).text;';
	const script = [callAnswer("codemode", { code }), "Started.", "It is done."];
	const provider = await testModelProvider(s.t, { workspace: home, by: s.owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await s.t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: home, name: "Kites", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
	const client = await s.t.client(s.owner, context);
	await client.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		const read = withTicks(feed, "read")!;
		const entries = async () => (await read.entries({ limit: 50, order: "ascending" }, ctx)).items as EntryRecord[];
		await withTicks(feed, "send")!.submit(
			{ parts: ["A kite, no hurry."], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
		await eventually(entries, (all) => JSON.stringify(all).includes("Started."), 40_000);
		const jobs = async () => ((await (await s.api(s.owner, "GET", "/jobs")).json()) as any).jobs;
		assert.equal((await jobs()).length, 1);
		go();
		const all = await eventually(entries, (list) => JSON.stringify(list).includes("It is done."), 40_000);
		const told = all.filter(({ kind }) => kind === JobEndedEntry.kind);
		assert.equal(told.length, 1);
		assert.match(JSON.stringify(told[0]!.model), /Studio finished your job/);
		// Told is told: a new engine says nothing more.
		process.kill((await s.engine())!, "SIGKILL");
		await eventually(jobs, (list) => list?.[0]?.state === "succeeded");
		await new Promise((resolve) => setTimeout(resolve, 1500));
		assert.equal((await entries()).filter(({ kind }) => kind === JobEndedEntry.kind).length, 1);
	}, context);
});
