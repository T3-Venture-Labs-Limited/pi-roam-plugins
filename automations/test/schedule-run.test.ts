// A schedule on a real server: its time comes, a session starts and its agent answers; one session woken twice; a time
// missed while the Pi was off, and a restart at every step, give exactly one run.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { RunEntry, type RunRow } from "../contract.ts";
import { AutomationsStore } from "../store.ts";
import {
	answers,
	as,
	asServer,
	automation,
	conversation,
	holding,
	inputs,
	localIn,
	runsOf,
	untilRuns,
	type World,
	world,
} from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world(["Here is your briefing.", "And the next."]);
});
afterEach(() => w.close());

const ZONE = "Asia/Jakarta";
const once = (ms: number) => ({
	kind: "schedule" as const,
	times: { kind: "once" as const, at: localIn(ms, ZONE), timeZone: ZONE },
});

it("starts a session at its time, whose agent answers", async () => {
	const id = await automation(w, { source: once(3_000), prompt: "Brief me." }, { name: "Briefing" });
	const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
	assert.equal(run!.source, "schedule");
	await conversation(w, run!.session, async (view, waitFor) => {
		await waitFor((now) => answers(now).length === 1);
		assert.deepEqual(answers(view()), ["Here is your briefing."]);
		const [input] = inputs(view(), RunEntry.kind);
		assert.match(input!, /\[SCHEDULED RUN\][\s\S]*Brief me\.$/);
	});
	assert.deepEqual(w.t.errors, []);
});

/** The sessions right in the project, by name. */
async function sessionsNamed(name: string): Promise<SessionId[]> {
	return as(w, w.owner, async (ctx) => {
		const home = await ctx.get(Workspace, { workspace: w.home });
		const children = await home.children.watch(ctx);
		await children.stop();
		return children.value.rows.filter((row) => row.name === name).map((row) => sessionOf(row.workspace));
	});
}

/** How many of `automation`'s messages session `session` holds, once its agent answered. */
function messagesIn(session: SessionId): Promise<number> {
	return conversation(w, session, async (view, waitFor) => {
		await waitFor((now) => answers(now).length > 0);
		return inputs(view(), RunEntry.kind).length;
	});
}

/** Runs `change` on the stopped server's store. */
function onStore(change: (db: DatabaseSync) => void): void {
	const [file] = readdirSync(w.t.dataDir, { recursive: true, encoding: "utf8" }).filter((each) =>
		/(^|\/)(server|chord|store|roam)[^/]*\.(db|sqlite)$/.test(each),
	);
	const db = new DatabaseSync(join(w.t.dataDir, file!));
	try {
		change(db);
	} finally {
		db.close();
	}
}

const DAILY = "DTSTART;TZID=Asia/Jakarta:20261113T100000\nRRULE:FREQ=DAILY";

/** Restarts the server; `between` runs while it is stopped. */
async function restart(between: () => void | Promise<void> = () => {}): Promise<void> {
	await w.t.stop(context);
	await between();
	w.t = await w.t.restart(context);
}

describe("a restart", () => {
	it("runs a time that passed while the Pi was off, once", async () => {
		const id = await automation(w, { source: once(1_500) }, { name: "Overnight" });
		await restart(() => new Promise((resolve) => setTimeout(resolve, 2_000)));
		const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
		await restart();
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		assert.deepEqual(
			(await runsOf(w, id)).map((each) => [each.run, each.status]),
			[[run!.run, "delivered"]],
		);
		assert.deepEqual(await sessionsNamed("Overnight"), [run!.session]);
		assert.equal(await messagesIn(run!.session), 1);
	});

	it("goes on with a run cut off at any step, in the same session, its message placed once", async () => {
		for (const [name, stopAt] of [
			["Cut early", () => true],
			["Cut with its session", (runs: readonly RunRow[]) => runs[0]?.session !== ""],
		] as const) {
			const id = await automation(w, { source: once(1_200) }, { name });
			await untilRuns(w, id, (runs) => runs.length > 0 && stopAt(runs));
			await restart();
			const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
			assert.deepEqual(await sessionsNamed(name), [run!.session], name);
			assert.equal(await messagesIn(run!.session), 1, name);
			assert.equal((await runsOf(w, id)).length, 1, name);
		}
	});

	it("finds the session whose make committed before anything recorded it", async () => {
		const id = await automation(w, { source: once(1_200) }, { name: "Lost" });
		const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
		// As a stop between the make's commit and the run's: pending again, its session unknown, its message there.
		await restart(() =>
			onStore((db) => {
				const [runs, messages] = ["runs", "messages"].map(
					(table) =>
						(
							db
								.prepare("select name from sqlite_master where type = 'table' and name like ?")
								.get(`%automations%${table}`) as { name: string }
						).name,
				);
				db.exec(`update "${runs}" set status = 'pending', session = '' where automation = '${id}'`);
				db.exec(
					`insert into "${messages}" (automation, run, text, title, note, "note$v", "$v") values ('${id}', '${run!.run}', 'Do it.', 'Lost', '{"name":"Lost"}', 1, 1)`,
				);
			}),
		);
		const [again] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
		assert.equal(again!.session, run!.session);
		assert.deepEqual(await sessionsNamed("Lost"), [run!.session]);
		assert.equal(await messagesIn(run!.session), 1);
	});

	it("skips a time missed by more than the hours allowed, never a pile-up, and goes on with the next", async () => {
		const id = await automation(w, { source: { kind: "schedule", times: { kind: "repeat", rule: DAILY } } });
		const set = (hours: number) =>
			onStore((db) => {
				const { name } = db
					.prepare("select name from sqlite_master where type = 'table' and name like '%automations%automations'")
					.get() as { name: string };
				// Last run days ago: many times passed since, the newest `hours` ago at least.
				db.exec(`update "${name}" set nextAt = ${Date.now() - hours * 3_600_000} where automation = '${id}'`);
			});
		await restart(() => set(24 * 9));
		const runs = await untilRuns(w, id, (now) => now.length > 0 && now[0]!.status !== "pending");
		assert.equal(runs.length, 1);
		// 10:00 in Jakarta is 03:00 UTC: whether today's is older than 6 hours depends on the hour of this test.
		const due = Number(runs[0]!.run.slice("due-".length));
		const late = Date.now() - due > 6 * 3_600_000;
		assert.deepEqual([runs[0]!.status, runs[0]!.reason], late ? ["skipped", "missed"] : ["delivered", ""]);
		await holding(w, id, async (ref, ctx) => {
			await until(ref.status!, (status) => status.nextAt > Date.now(), within("the next time", ctx));
			assert.equal(ref.enabled!.value, true);
		});
	});
});

it("wakes one session each time, made at the first run, and is finished after its last time", async () => {
	const id = await automation(w, { source: once(60_000), target: { session: "one" } }, { name: "Diary" });
	await holding(w, id, async (ref, ctx) => {
		await ref.runNow!({}, ctx);
	});
	const [first] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
	await holding(w, id, async (ref, ctx) => {
		await ref.runNow!({}, ctx);
		const [second] = await untilRuns(w, id, (runs) => runs.length === 2 && runs[0]!.status === "delivered");
		assert.equal(second!.session, first!.session);
		assert.equal(ref.status!.value.session, first!.session);
		await conversation(w, first!.session, async (view, waitFor) => {
			await waitFor((now) => answers(now).length === 2);
			assert.deepEqual(answers(view()), ["Here is your briefing.", "And the next."]);
		});
		await ref.change!({ source: once(1_200) }, ctx);
		await untilRuns(w, id, (runs) => runs.length === 3 && runs[0]!.status === "delivered");
		await until(ref.status!, (status) => status.off === "finished", within("the end", ctx));
		assert.equal(ref.enabled!.value, false);
	});
});

it("runs nothing while all are paused, or in an archived place", async () => {
	const id = await automation(w, { source: once(1_200) }, { name: "Quiet" });
	await asServer(w, async (ctx) => (await ctx.get(AutomationsStore, {})).pause({ paused: true }, ctx));
	const [run] = await untilRuns(w, id, (runs) => runs.length > 0);
	assert.deepEqual([run!.status, run!.reason], ["skipped", "paused"]);
	await asServer(w, async (ctx) => (await ctx.get(AutomationsStore, {})).pause({ paused: false }, ctx));
	const other = await automation(w, { source: once(1_500) }, { name: "Archived" });
	await asServer(w, async (ctx) => {
		const pi = await ctx.get(Workspace, { workspace: await (await ctx.get(Things, {})).pi({}, ctx) });
		await withTicks(pi, "move")!.archiveWorkspace({ workspace: w.home, archived: true }, ctx);
	});
	await new Promise((resolve) => setTimeout(resolve, 2_500));
	assert.deepEqual(await runsOf(w, other), []);
	await asServer(w, async (ctx) => {
		const pi = await ctx.get(Workspace, { workspace: await (await ctx.get(Things, {})).pi({}, ctx) });
		await withTicks(pi, "move")!.archiveWorkspace({ workspace: w.home, archived: false }, ctx);
	});
	await untilRuns(w, other, (runs) => runs[0]?.status === "delivered");
});
