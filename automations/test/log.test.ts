// How runs end, in the log, on a real server with real sessions: told by the session, asked for where nobody told, and
// never by anyone else.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type SessionId, until, uuidv7, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { type AutomationId, type LogRow, MyAutomations, type SaidRun } from "../contract.ts";
import { RunRecords, RunReports } from "../own.ts";
import { AutomationsStore } from "../store.ts";
import {
	answers,
	as,
	asServer,
	automation,
	conversation,
	holding,
	logOf,
	onStore,
	restart,
	runsOf,
	type SettingsOver,
	untilLog,
	type World,
	world,
} from "./world.ts";

let w: World;
const start = async (script: readonly string[]) => {
	w = await world(script);
};
afterEach(() => w.close());

const run = (id: AutomationId) => holding(w, id, (ref, ctx) => ref.runNow!({}, ctx));
const outcomes = (rows: readonly LogRow[]) => rows.map((row) => row.outcome);
const newest = async (id: AutomationId, done: (row: LogRow) => boolean) =>
	(await untilLog(w, id, (rows) => rows[0] !== undefined && done(rows[0])))[0]!;
const say = (session: SessionId, text: string) =>
	as(w, w.owner, async (ctx) => {
		const send = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "send")!;
		await send.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
	});
const stop = (session: SessionId) =>
	as(w, w.owner, async (ctx) =>
		withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "stop")!.abort(ctx),
	);
const wait = (seconds: number) => callAnswer("bash", { command: `sleep ${seconds}` });
const ONE: SettingsOver = { target: { session: "one" } };

describe("a session tells", () => {
	it("that its agent answered, with the first line, when, and where", async () => {
		await start(["## Two calls today\n\nThe first at 10."]);
		const id = await automation(w, {});
		await run(id);
		const row = await newest(id, (now) => now.outcome === "done");
		assert.equal(row.line, "Two calls today");
		assert.ok(row.endedAt >= row.at && row.endedAt <= Date.now());
		assert.ok(row.byHand && row.entry > 0 && row.conversation === ROOT_MAIN);
		assert.deepEqual(w.t.errors, []);
	});

	it("that no model could answer, with why", async () => {
		await start(["Hello."]);
		const id = await automation(w, ONE);
		await run(id);
		await newest(id, (now) => now.outcome === "done");
		await asServer(w, async (ctx) => {
			const home = withTicks(await ctx.get(Workspace, { workspace: w.home }), "move")!;
			await home.removeThing({ thing: w.model.provider }, ctx);
		});
		await run(id);
		const row = await newest(id, (now) => now.outcome === "failed");
		assert.equal(row.reason, "no_model");
		assert.notEqual(row.error, "");
		assert.deepEqual([row.line, row.endedAt > 0], ["", true]);
		// Only a run that never reached its session counts toward switching it off.
		await holding(w, id, async (ref) => assert.equal(ref.status!.value.failures, 0));
	});

	it("that someone stopped it", async () => {
		await start([wait(30), "Never."]);
		const id = await automation(w, {});
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "running");
		await conversation(w, session, async (_view, waitFor) => waitFor((now) => now.entries.length > 0));
		await stop(session);
		const row = await newest(id, (now) => now.outcome !== "running");
		assert.deepEqual([row.outcome, row.reason], ["stopped", "aborted"]);
	});

	it("only its own end, not that of the work before it, and each of two in turn", async () => {
		await start(["Hello.", wait(2), "For the person.", "For the first.", "For the second."]);
		const id = await automation(w, ONE);
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "done");
		await say(session, "Work a while.");
		await conversation(w, session, async (_view, waitFor) => waitFor((now) => now.entries.length > 3));
		await run(id);
		await run(id);
		await conversation(w, session, async (_view, waitFor) =>
			waitFor((now) => answers(now).includes("For the person.")),
		);
		const rows = await untilLog(w, id, (now) => now.length === 3 && now.every((row) => row.outcome === "done"));
		const lines = rows.map((row) => row.line);
		assert.ok(!lines.includes("For the person."), lines.join());
		assert.deepEqual(new Set(rows.map((row) => row.entry)).size, 3);
	});

	it("an end before its session archives itself", async () => {
		await start([callAnswer("codemode", { code: "return await tools.pi__sessions__session__archive({});" }), "Bye."]);
		const id = await automation(w, {});
		await run(id);
		const row = await newest(id, (now) => now.endedAt > 0);
		assert.deepEqual([row.outcome, row.line], ["done", "Bye."]);
	});
});

describe("the server", () => {
	beforeEach(() => {
		process.env.AUTOMATIONS_ASK_MS = "1500";
	});
	afterEach(() => {
		delete process.env.AUTOMATIONS_ASK_MS;
	});
	/** Forgets what the log knows of `id`'s runs, as if the report had been lost. */
	const forget = (id: AutomationId) =>
		onStore(w, (db, table) =>
			db.exec(
				`update "${table("log")}" set outcome = 'running', line = '', endedAt = 0, conversation = '', entry = 0 where automation = '${id}'`,
			),
		);

	it("asks the session where a report was lost, once Pi is back", async () => {
		await start(["Here it is."]);
		const id = await automation(w, {});
		await run(id);
		const told = await newest(id, (now) => now.outcome === "done");
		await restart(w, () => forget(id));
		const asked = await newest(id, (now) => now.outcome === "done");
		assert.deepEqual([asked.line, asked.entry, asked.conversation], [told.line, told.entry, told.conversation]);
		assert.ok(Math.abs(asked.endedAt - told.endedAt) < 5_000);
	});

	it("says a run waits while its session hasn't come to it, and hears its end later", async () => {
		await start(["Hello.", wait(60), "Went on.", "Now yours."]);
		const id = await automation(w, ONE);
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "done");
		await say(session, "Work a while.");
		await conversation(w, session, async (_view, waitFor) => waitFor((now) => now.entries.length > 3));
		await run(id);
		await newest(id, (now) => now.outcome === "waiting");
		// The work before it is stopped: it stays in the queue until the session goes on.
		await stop(session);
		await new Promise((resolve) => setTimeout(resolve, 2_000));
		assert.equal((await logOf(w, id))[0]!.outcome, "waiting");
		await say(session, "Go on.");
		await newest(id, (now) => now.outcome === "done");
	});

	it("asks at once after a start for a run that waited, and for one whose delivery gave up on it", async () => {
		await start(["One.", "Two."]);
		const id = await automation(w, ONE);
		await run(id);
		const first = await newest(id, (now) => now.outcome === "done");
		await run(id);
		await newest(id, (now) => now.outcome === "done" && now.run !== first.run);
		await restart(w, () => {
			forget(id);
			onStore(w, (db, table) => {
				const log = table("log");
				db.exec(`update "${log}" set outcome = 'waiting', askedAt = ${Date.now()} where run = '${first.run}'`);
				db.exec(`update "${log}" set outcome = 'failed', error = 'slow' where run <> '${first.run}'`);
			});
		});
		const rows = await untilLog(w, id, (now) => now.every((row) => row.outcome === "done"));
		assert.deepEqual(rows.map((row) => row.line).sort(), ["One.", "Two."]);
	});

	it("leaves a run that never reached its session failed, and gives a failure it asked for no made-up length", async () => {
		await start(["Hello.", wait(30), "Never."]);
		const id = await automation(w, ONE);
		await run(id);
		const first = await newest(id, (now) => now.outcome === "done");
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "running" && now.run !== first.run);
		await conversation(w, session, async (_view, waitFor) => waitFor((now) => now.entries.length > 4));
		await stop(session);
		const stopped = await newest(id, (now) => now.outcome === "stopped");
		await restart(w, () => {
			onStore(w, (db, table) => {
				const log = table("log");
				db.exec(
					`update "${log}" set outcome = 'running', endedAt = 0, conversation = '' where run = '${stopped.run}'`,
				);
				// As a delivery that failed before its message was there.
				db.exec(
					`update "${log}" set outcome = 'failed', error = 'gone', line = '', endedAt = 0, conversation = '', run = 'run-x' where run = '${first.run}'`,
				);
			});
		});
		const rows = await untilLog(w, id, (now) => now.some((row) => row.outcome === "stopped"));
		const again = rows.find((row) => row.run === stopped.run)!;
		assert.equal(again.endedAt, again.at);
		await new Promise((resolve) => setTimeout(resolve, 2_000));
		assert.deepEqual((await logOf(w, id)).find((row) => row.run === "run-x")!.outcome, "failed");
	});

	it("says nobody knows any more for an archived session, until its session tells after all", async () => {
		await start(["Hello."]);
		const id = await automation(w, {});
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "done");
		await asServer(w, async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: w.home }), "move")!.archiveWorkspace(
				{ workspace: session, archived: true },
				ctx,
			),
		);
		await restart(w, () => forget(id));
		const row = await newest(id, (now) => now.outcome === "lost");
		assert.equal(row.endedAt, 0);
		const said: SaidRun = { ...DONE, line: "After all" };
		assert.ok(
			await asServer(w, async (ctx) =>
				(await ctx.get(AutomationsStore, {})).said({ automation: id, run: row.run, session, said }, ctx),
			),
		);
		assert.equal((await logOf(w, id))[0]!.line, "After all");
	});
});

const DONE: SaidRun = {
	outcome: "done",
	reason: "",
	error: "",
	line: "",
	endedAt: Date.now() as SaidRun["endedAt"],
	conversation: ROOT_MAIN,
	entry: 1,
};

describe("a report", () => {
	it("counts from the run's own session alone, once, and outlives the delivery it overtook", async () => {
		await start(["First.", "Second."]);
		const id = await automation(w, {});
		await run(id);
		const mine = await newest(id, (now) => now.outcome === "done");
		await run(id);
		const other = await newest(id, (now) => now.outcome === "done" && now.run !== mine.run);
		const report = (session: SessionId, worker: SessionId, line: string) =>
			as(w, { kind: "worker", session: worker } as never, async (ctx) =>
				(await ctx.get(RunReports, { session })).ended(
					{ automation: id, run: mine.run, said: { ...DONE, line } },
					ctx,
				),
			);
		await refused(report(mine.session, other.session, "Not mine"), "forbidden");
		await report(other.session, other.session, "Not mine");
		await report(mine.session, mine.session, "Twice");
		await refused(
			as(w, w.owner, (ctx) => ctx.get(RunRecords, { session: mine.session })),
			"forbidden",
		);
		assert.equal((await logOf(w, id)).find((row) => row.run === mine.run)!.line, mine.line);

		// Its delivery failed on its time, and it was answered after all.
		await restart(w, () =>
			onStore(w, (db, table) => {
				db.exec(`update "${table("runs")}" set status = 'failed', error = 'slow' where run = '${mine.run}'`);
				db.exec(
					`update "${table("log")}" set outcome = 'failed', error = 'slow', line = '', endedAt = 0, conversation = '' where run = '${mine.run}'`,
				);
			}),
		);
		assert.deepEqual(outcomes(await logOf(w, id)), ["done", "failed"]);
		await report(mine.session, mine.session, "Late");
		const late = (await logOf(w, id)).find((row) => row.run === mine.run)!;
		assert.deepEqual([late.outcome, late.error, late.line], ["done", "", "Late"]);

		// Its answer came before its delivery was settled: Pi stopped in between and settles it now.
		await restart(w, () =>
			onStore(w, (db, table) => {
				db.exec(`update "${table("runs")}" set status = 'pending' where run = '${mine.run}'`);
				db.exec(
					`insert into "${table("messages")}" (automation, run, text, title, note, "note$v", "$v") values ('${id}', '${mine.run}', 'Do it.', 'Job', '{"name":"Job"}', 1, 1)`,
				);
			}),
		);
		for (let turn = 0; (await runsOf(w, id)).some((row) => row.status === "pending"); turn++) {
			assert.ok(turn < 200, "it was never settled");
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		assert.equal((await logOf(w, id)).find((row) => row.run === mine.run)!.line, "Late");
	});
});

it("keeps what never reached a session, with why, and a skipped time on its own day", async () => {
	await start(["Hello."]);
	const id = await automation(w, {
		source: { kind: "webhook", auth: "none", events: ["push"] },
	});
	const event = (eventId: string, eventType: string) => ({
		source: "webhook",
		eventId,
		eventType,
		data: {},
		summary: eventType,
		bytes: 2,
		receivedAt: Date.now(),
	});
	await asServer(w, async (ctx) => {
		const store = await ctx.get(AutomationsStore, {});
		for (const [eventId, type] of [
			["a", "ping"],
			["b", "push"],
			["b", "push"],
		] as const)
			await store.start(
				{ automation: id, name: "Job", event: event(eventId, type), test: false, quiet: false },
				ctx,
			);
		await store.rejected({ automation: id, summary: "POST from 203.0.113.1", bytes: 0, reason: "bad-token" }, ctx);
	});
	const rows = await untilLog(w, id, (now) => now.length === 4 && now.every((row) => row.outcome !== "starting"));
	const byReason = Object.fromEntries(rows.map((row) => [row.reason, row.outcome]));
	assert.deepEqual([byReason.filtered, byReason.duplicate, byReason["bad-token"]], ["ignored", "ignored", "refused"]);

	const daily = "DTSTART;TZID=Asia/Jakarta:20261113T100000\nRRULE:FREQ=DAILY";
	const missed = await automation(w, {
		source: { kind: "schedule", times: { kind: "repeat", rule: daily } },
		limits: { perHour: 12, gapSeconds: 0, eventChars: 1_000, catchUpHours: 0 },
	});
	await restart(w, () =>
		onStore(w, (db, table) =>
			db.exec(
				`update "${table("_automations")}" set nextAt = ${Date.now() - 50 * 3_600_000} where automation = '${missed}'`,
			),
		),
	);
	const row = await newest(missed, () => true);
	const due = Number(row.run.slice("due-".length));
	assert.equal(row.dueAt, due);
	assert.equal(row.at, row.outcome === "skipped" ? due : row.at);
});

describe("a run's place", () => {
	const place = (id: AutomationId, name: string) =>
		as(w, w.owner, async (ctx) => {
			const own = await ctx.get(MyAutomations, {});
			await until(own.list, (list) => list.length > 0, within("the list", ctx));
			return own.place({ automation: id, run: name }, ctx);
		});

	it("is known once it ended, and asked for of a run from before the log, which stays as it was", async () => {
		await start(["Hello."]);
		const id = await automation(w, {});
		await run(id);
		const { run: name, session, entry } = await newest(id, (now) => now.outcome === "done");
		assert.deepEqual(await place(id, name), { session, conversation: ROOT_MAIN, entry });
		await restart(w, () => onStore(w, (db, table) => db.exec(`delete from "${table("log")}"`)));
		await newest(id, (now) => now.outcome === "started" && now.entry === 0);
		assert.deepEqual(await place(id, name), { session, conversation: ROOT_MAIN, entry });
		const [row] = await logOf(w, id);
		assert.deepEqual([row!.outcome, row!.line, row!.entry], ["started", "", entry]);
		assert.equal(await place(id, "never"), null);
	});

	it("isn't said while the run waits, and leads there once its session took it", async () => {
		await start(["Hello.", wait(4), "Went on.", "Now yours."]);
		const id = await automation(w, ONE);
		await run(id);
		const { session } = await newest(id, (now) => now.outcome === "done");
		await say(session, "Work a while.");
		await conversation(w, session, async (_view, waitFor) => waitFor((now) => now.entries.length > 3));
		await run(id);
		const { run: name } = await newest(id, (now) => now.outcome === "running");
		assert.equal(await place(id, name), null);
		const { entry } = await newest(id, (now) => now.outcome === "done" && now.run === name);
		assert.equal((await place(id, name))!.entry, entry);
	});
});
