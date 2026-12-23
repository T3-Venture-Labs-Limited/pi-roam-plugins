// A chat's runs on a real server and a real chat worker with a faux model, up to the stand-in for Langfuse.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, UsageDoc } from "@earendil-works/pi-roam/v1/worker";
import { answerKey } from "../answer-key.ts";
import { timeZone } from "../clock.ts";
import { HealthPage, RecordKind } from "../contract.ts";
import { Follower } from "../follow.ts";
import { weekOf } from "../numbers.ts";
import { OwnAnswer, OwnHealth, type RunNumbers } from "../own.ts";
import { RunsStore, type StoredRun } from "../store.ts";
import { type Fakes, fakes } from "./fakes.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const O = "langfuse.observation.";

let f: Fakes;
let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	f = await fakes();
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await f.close();
	}
});

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);
const script = (code: string) =>
	fauxAssistantMessage([fauxText("I look."), fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);

async function eventually<T>(
	what: string,
	fn: () => T | undefined | false | Promise<T | undefined | false>,
): Promise<T> {
	const end = Date.now() + 15_000;
	for (;;) {
		const got = await fn();
		if (got !== undefined && got !== false) return got;
		if (Date.now() > end) throw new Error(`never: ${what}`);
		await delay(30);
	}
}
const rows = () =>
	asServer(async (ctx) => (await ctx.get(RunsStore, {})).between({ from: 0 as EpochMs, to: 9e15 as EpochMs }, ctx));
const row = (n: number) =>
	eventually(`${n} runs`, async () => {
		const all = (await rows()).toSorted((a, b) => a.startedAt - b.startedAt || a.first - b.first);
		return all.length >= n && (all as StoredRun[]);
	});
const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => {
	const client = await t.client(await owner(t, context), context);
	try {
		return await client.root(fn, context);
	} finally {
		await client.close(context);
	}
};

it("records a run with its tool, and takes a message later as his word on it", async () => {
	h.respond([script("return 14"), said("There are 14 teapots."), said("Sorry, 15.")]);
	await h.ask("How many teapots? My password is hunter22", context);
	const [run] = await row(1);
	assert.deepEqual([run!.by, run!.ending, run!.calls, run!.imported], ["person", "answered", 1, false]);
	const root = await eventually("the run in Langfuse", () => f.named("run")[0]);
	assert.equal(f.attribute(root, `${O}output`), "There are 14 teapots.");
	assert.equal(f.attribute(root, "langfuse.session.id"), h.session);
	assert.equal(f.named("codemode").length, 1);
	assert.ok(!JSON.stringify([...f.spans.values()]).includes("hunter22"));
	assert.ok(run!.waitMs !== null);

	await h.ask("That is wrong, count again", context);
	await row(2);
	const judged = await eventually("Jev's word", async () => (await rows()).find(({ corrected }) => corrected >= 0));
	assert.equal(judged.trace, run!.trace);
	assert.equal(judged.corrected, 0.95);
	assert.equal(judged.kind, "wrong");
	const [asked] = f.asked;
	assert.deepEqual(asked!.state, {
		earlier_request: "How many teapots? My password is [removed]",
		previous_answer: "There are 14 teapots.",
		next_message: "That is wrong, count again",
	});
	assert.deepEqual(asked!.provider, {
		only: ["typesafe"],
		allow_fallbacks: false,
		data_collection: "deny",
		zdr: true,
	});
	const names = await eventually("its scores", () => {
		const all = [...f.scores.values()].filter(({ traceId }) => traceId === run!.trace).map(({ name }) => name);
		return all.length >= 3 && all.sort();
	});
	assert.deepEqual(names, ["reply_corrected", "reply_kind", "reply_unclear"]);
	assert.deepEqual(h.errors, []);
});

it("measures the wait for the first words, also when a tool came before them", async () => {
	/** As a provider answers: begun with the request, there `ms` later. */
	const slowly =
		(ms: number, content: Parameters<typeof fauxAssistantMessage>[0], stopReason: "toolUse" | "stop") => async () => {
			const timestamp = Date.now();
			await delay(ms);
			return fauxAssistantMessage(content, { stopReason, timestamp });
		};
	h.respond([
		slowly(400, [fauxToolCall("codemode", { code: "return 1" })], "toolUse"),
		slowly(1500, [fauxText("Here it is, after a while.")], "stop"),
	]);
	const from = Date.now();
	await h.ask("Look it up", context);
	const [run] = await row(1);
	const took = Date.now() - from;
	assert.ok(run!.waitMs! >= 1850 && run!.waitMs! <= Math.min(took, 1900 + 700), `${run!.waitMs}`);
	const firsts = run!.models.flatMap(({ firstMs }) => firstMs);
	assert.equal(firsts.length, 2);
	assert.ok(Math.abs(firsts[1]! - 1500) < 300, `${firsts}`);
});

it("goes on after a restart where it was, without a run twice", async () => {
	f.langfuse = "down";
	h.respond([said("One."), said("Two.")]);
	await h.ask("First", context);
	await h.restart(context);
	await h.ask("Second", context);
	const all = await row(2);
	await h.restart(context);
	await delay(300);
	assert.equal((await rows()).length, 2);
	f.langfuse = "usual";
	await eventually("both in Langfuse", () => f.named("run").length === 2);
	await delay(300);
	assert.ok([...f.brought.values()].every((times) => times === 1));
	assert.equal(new Set(all.map(({ trace }) => trace)).size, 2);
});

it("records nothing of a chat where it is switched off, also not later", async () => {
	const kind = await asServer(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: RecordKind.name });
		return until(thing, (id) => id !== "", within("the switch", ctx));
	});
	const turn = (on: boolean) =>
		asOwner(async (ctx) => {
			const held = await ctx.get(RecordKind.contract, { workspace: PI_WORKSPACE, thing: kind });
			await held.switchTool!({ tool: "record", on }, ctx);
		});
	await turn(false);
	h.respond([said("Secretly."), said("Openly.")]);
	await h.ask("Quiet please", context);
	await delay(800);
	assert.equal((await rows()).length, 0);
	await turn(true);
	await h.ask("And now?", context);
	const all = await row(1);
	assert.equal(all.length, 1);
	assert.equal(all[0]!.startedAt > 0 && f.asked.length, 0);
	assert.ok(!JSON.stringify([...f.spans.values()]).includes("Secretly"));
});

it("gives the owner an answer's figures and takes his thumb; nobody else", async () => {
	h.respond([said("There are 14 teapots.")]);
	await h.ask("How many?", context);
	const [run] = await row(1);
	const params = { at: run!.answerAt, key: answerKey("There are  14 teapots.\n") };
	await asOwner(async (ctx) => {
		const answer = await ctx.get(OwnAnswer, params);
		const figures = await until(answer.figures, (now) => now !== null, within("the figures", ctx));
		assert.equal(figures!.trace, run!.trace);
		await answer.rate({ thumb: "down", reasons: ["wrong"], note: "15, not 14" }, ctx);
		await until(answer.figures, (now) => now?.rating.thumb === "down", within("the thumb", ctx));
	});
	const thumb = () => [...f.scores.values()].find(({ name }) => name === "owner_thumb");
	assert.equal((await eventually("the thumb in Langfuse", thumb)).comment, "wrong or doesn't work: 15, not 14");
	await asOwner(async (ctx) => {
		const answer = await ctx.get(OwnAnswer, params);
		await until(answer.figures, (now) => now !== null, within("the figures", ctx));
		await answer.rate({ thumb: "none", reasons: [], note: "" }, ctx);
	});
	await eventually("the thumb taken back", () => thumb() === undefined);
	const guest = await t.client(await person(t, { name: "Guest" }, context), context);
	try {
		await assert.rejects(guest.root(async (ctx) => ctx.get(OwnAnswer, params), context));
		await assert.rejects(guest.root(async (ctx) => ctx.get(OwnHealth, {}), context));
	} finally {
		await guest.close(context);
	}
});

it("tells the week on the page", async () => {
	h.respond([said("One.\n\nStatus: done"), said("Two.")]);
	await h.ask("First", context);
	await h.ask("what do you mean?", context);
	await row(2);
	await eventually("Jev's word", async () => (await rows()).some(({ unclear }) => unclear > 0.5));
	const health = await asOwner(async (ctx) => {
		const page = await ctx.get(OwnHealth, {});
		const week = await page.week({ back: 0 }, ctx);
		const cards = await page.cards({}, ctx);
		await page.mark({ trace: cards[0]!.trace, wrong: true }, ctx);
		return { week, cards, after: await page.week({ back: 0 }, ctx), left: await page.cards({}, ctx) };
	});
	assert.equal(health.week.week.runs, 2);
	assert.equal(
		health.week.days.reduce((sum, { runs }) => sum + runs, 0),
		2,
	);
	// No mark, no number.
	assert.deepEqual(health.week.week.right, { yes: 0, of: 0 });
	assert.deepEqual(
		health.cards.map(({ next }) => next),
		["what do you mean?"],
	);
	assert.deepEqual(health.after.week.right, { yes: 0, of: 1 });
	assert.deepEqual(health.after.runs[0]?.troubles, ["undone", "unclear"]);
	assert.deepEqual(health.left, []);
});

it("shows no figures when two answers can't be told apart", async () => {
	h.respond([said("Done.")]);
	await h.ask("Do it", context);
	const [run] = await row(1);
	const params = { at: run!.answerAt, key: run!.answerKey };
	const figures = (want: (now: unknown) => boolean) =>
		asOwner(async (ctx) => until((await ctx.get(OwnAnswer, params)).figures, want, within("the figures", ctx)));
	assert.equal((await figures((now) => now !== null))!.trace, run!.trace);
	await asServer(async (ctx) => {
		const store = await ctx.get(RunsStore, {});
		const {
			session: _session,
			chat,
			project,
			replyAt: _r,
			corrected: _c,
			unclear: _u,
			kind: _k,
			mark: _m,
			...rest
		} = run!;
		const { thumb: _t, rating: _rating, ...numbers } = rest;
		await store.add(
			{
				session: "01900000-0000-7000-8000-000000000002" as never,
				chat,
				project,
				run: { ...numbers, trace: "a".repeat(32) } as never,
				bookmark: { through: 9, from: 1, counted: 0, before: 0 },
				replyTo: null,
			},
			ctx,
		);
	});
	await delay(200);
	await asOwner(async (ctx) => {
		const answer = await ctx.get(OwnAnswer, params);
		await delay(300);
		assert.ok(answer.figures.value === null);
	});
});

it("hands over a fork's own runs only, and its past stays with the first one", async () => {
	h.respond([said("One."), said("Two, in the fork.")]);
	await h.ask("First", context);
	const [first] = await row(1);
	const { durable } = await h.harness(context);
	const main = (await durable.commit((tx) => tx.scanConversations({}, 10), context)).items[0]!;
	const fork = await durable.commit(
		(tx) => tx.forkConversation(main.id, first!.last as never, { ownership: { kind: "ownerless" } }),
		context,
	);
	const conversation = (await durable.conversation(fork.id, context))!;
	const by = { kind: "person", person: (await owner(t, context)).person, name: "Sam" } as const;
	await conversation.submit({ ...inputDraft(by, "Second", []), whenBusy: "steer", requestId: "second" }, context);
	const all = await row(2);
	await delay(300);
	assert.equal((await rows()).length, 2);
	assert.notEqual(all[1]!.conversation, first!.conversation);
	assert.ok(all[1]!.first > first!.last);
});

/** What a message, an answer and a shortened chat look like in the store. */
const wrote = (text: string) => ({
	...inputDraft({ kind: "person", person: "sam" as never, name: "Sam" }, text, []).entry,
	model: [
		{
			role: "user",
			timestamp: Date.now(),
			content: [
				{ type: "text", text: "<sender/>" },
				{ type: "text", text },
			],
		},
	],
});
const answered = (text: string, total: number, more: object = {}) => ({
	kind: "pi.assistant",
	model: [{ ...said(text), model: "m", timestamp: Date.now(), durationMs: 5, usage: spentOn(total), ...more }],
});
const spentOn = (total: number) => ({
	input: 10,
	output: 100,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 110,
	cost: { input: 0, output: total, cacheRead: 0, cacheWrite: 0, total },
});
/** Writes `entries` in the chat, for `cost` as Pi Roam counts it. */
const append = async (cost: number, ...entries: object[]) => {
	const { durable } = await h.harness(context);
	const main = (await durable.commit((tx) => tx.scanConversations({}, 10), context)).items[0]!;
	await durable.commit(async (tx) => {
		const doc = (await tx.doc(UsageDoc, main.id)) as { models: Record<string, ReturnType<typeof spentOn>> };
		doc.models["x/m"] = spentOn((doc.models["x/m"]?.cost.total ?? 0) + cost);
		for (const entry of entries) await tx.appendEntry(main.id, entry as never);
	}, context);
};
const costs = async (...want: number[]) =>
	eventually(`costs ${want}`, async () => {
		const all = (await rows()).toSorted((a, b) => a.first - b.first).slice(1);
		return JSON.stringify(all.map(({ cost, upkeep }) => cost + upkeep)) === JSON.stringify(want) && all;
	});

it("keeps the total equal to Pi Roam's own when something comes after a run's end", async () => {
	h.respond([said("Hi.")]);
	await h.ask("Zero", context);
	await row(1);
	await append(1, wrote("First"), answered("One", 1));
	await costs(1);
	await append(0.5, {
		kind: "pi.compaction",
		data: { reason: "manual" },
		model: [{ role: "user", timestamp: Date.now(), content: [{ type: "text", text: "so far" }] }],
	});
	await costs(1.5);
	await append(2.25, wrote("Second"), answered("Two", 2));
	await costs(1.5, 2.25);
	await append(1, wrote("Third"), answered("", 1, { stopReason: "error", content: [] }));
	const failed = await costs(1.5, 2.25, 1);
	assert.equal(failed[2]!.ending, "failed");
	await eventually("its score", () => [...f.scores.values()].some(({ name }) => name === "fact_failed"));
	// It goes on without a new message: the same run, now answered.
	await append(3, answered("After all.", 3));
	const after = await costs(1.5, 2.25, 4);
	assert.equal(after[2]!.ending, "answered");
	await eventually("its score taken back", () => ![...f.scores.values()].some(({ name }) => name === "fact_failed"));
});

it("asks Jev a few times only when its answer can't be read, and counts what that cost", async () => {
	f.judge = () => undefined as never;
	h.respond([said("One."), said("Two.")]);
	await h.ask("First", context);
	await h.ask("Second", context);
	await row(2);
	await delay(5_000);
	assert.ok(f.asked.length >= 3 && f.asked.length <= 5, `${f.asked.length}`);
	const spent = await asServer(async (ctx) =>
		(await ctx.get(RunsStore, {})).spent({ week: weekOf(Date.now(), timeZone(), 0).from as EpochMs }, ctx),
	);
	assert.ok(spent > 0);
});

it("measures nothing of an answer that was being written when it came", async () => {
	const begun = Date.now() - 20_000;
	const text = "I have been writing for 19 seconds";
	const entries = [
		{ id: 1, conversationId: 1, ...wrote("Go") },
		{
			id: 2,
			conversationId: 1,
			...answered(`${text} and now it is done`, 1, { timestamp: begun, durationMs: 21_000 }),
		},
	];
	const harness = {
		observeCommits: () => ({ detach() {} }),
		commit: async () => ({ items: [{ id: 1 }] }),
		observeDoc: async () => ({
			value: { run: {}, generation: { message: { timestamp: begun, content: [{ type: "text", text }] } } },
			detach() {},
		}),
		conversation: async () => ({
			entries: async (query: { order?: string; minEntryId: number }) => ({
				items: query.order === undefined ? entries.slice(-1) : entries.filter(({ id }) => id >= query.minEntryId),
			}),
		}),
		snapshot: async () => undefined,
	};
	const done = Promise.withResolvers<RunNumbers>();
	const nothing = async () => null;
	const feed = {
		state: { watch: async () => ({ start() {}, stop: nothing }) },
		about: async () => ({ through: 0, from: 0, counted: 0, before: 0, on: true, since: 0, chat: "", project: "" }),
		put: nothing,
		settled: nothing,
		done: async ({ run }: { run: RunNumbers }) => done.resolve(run),
	};
	const stop = new AbortController();
	const running = new Follower(h.session, harness as never, feed as never)
		.run(() => {}, withAbortSignal(stop.signal, context))
		.catch(() => {});
	const run = await done.promise;
	stop.abort();
	await running;
	assert.equal(run.waitMs, null);
	assert.deepEqual([run.models[0]!.firstMs, run.models[0]!.timedMs], [[], 0]);
});

it("gives what was made under its old name the new one, and leaves a name of his alone", async () => {
	const page = await asServer(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		return thingIdFor(pi, HealthPage, "health");
	});
	const name = () => asServer(async (ctx) => (await ctx.get(Things, {})).nameOf({ thing: page }, ctx));
	await eventually("the page", async () => (await name()) === "Langfuse");
	const call = (as: string) =>
		asServer(async (ctx) => (await ctx.get(Things, {})).rename({ thing: page, name: as }, ctx));
	await call("My agents");
	t = await t.restart(context);
	await delay(1_000);
	assert.equal(await name(), "My agents");
	await call("Agent health");
	t = await t.restart(context);
	await eventually("the new name", async () => (await name()) === "Langfuse");
});
