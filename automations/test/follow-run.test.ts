/// <reference lib="esnext.temporal" />
// A computer that travels, on a real server: automations that follow its time zone move along while Pi runs and across
// a restart, run once for each date and time on its clock, and one with a zone of its own stays where it is. The
// computer's zone is a link of the test's own; the machine's is never touched.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { FAKES } from "../clock.ts";
import { type AutomationId, ComputerClock, MyAutomations } from "../contract.ts";
import { COMPUTER } from "../engine/schedule-form.ts";
import { as, automation, holding, localIn, runsOf, travel, untilRuns, type World, world } from "./world.ts";

const JAKARTA = "Asia/Jakarta";
const PARIS = "Europe/Paris";
const HOUR = 3_600_000;

let w: World;
let folder: string;
let link: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "automations-zone-"));
	link = join(folder, "localtime");
	process.env[FAKES.localtime] = link;
	process.env[FAKES.look] = "100";
});
afterEach(async () => {
	await w?.close();
	delete process.env[FAKES.localtime];
	delete process.env[FAKES.look];
	await rm(folder, { recursive: true, force: true });
});

/** A rule for every day at the time the clock of `zone` shows `ms` from now, first that day. */
const daily = (ms: number, zone: string) => ({
	kind: "schedule" as const,
	times: { kind: "repeat" as const, rule: `DTSTART:${basic(localIn(ms, zone))}\nRRULE:FREQ=DAILY` },
});
const basic = (local: string) => local.replace(/[-:]/g, "");
/** When the clock of `zone` shows `local`, `days` later. */
const moment = (local: string, zone: string, days = 0) =>
	Temporal.PlainDateTime.from(local).add({ days }).toZonedDateTime(zone).epochMilliseconds;

/** Waits until automation `id`'s next time is `at`. */
const untilNext = (id: AutomationId, at: number) =>
	holding(w, id, async (ref, ctx) => {
		await until(ref.status!, (status) => status.nextAt === at, within(`the next time ${new Date(at)}`, ctx));
	});

/** Restarts the server; `between` runs while it is stopped. */
async function restart(between: () => void): Promise<void> {
	await w.t.stop(context);
	between();
	w.t = await w.t.restart(context);
}

const settled = (runs: readonly { readonly status: string }[]) => runs.length > 0 && runs[0]!.status !== "pending";
const quiet = () => new Promise((resolve) => setTimeout(resolve, 1_500));

it("goes west after today's run: not again today, tomorrow at the same time on the new clock; and back", async () => {
	travel(link, JAKARTA);
	w = await world();
	const local = localIn(3_000, JAKARTA);
	const id = await automation(w, { source: daily(3_000, JAKARTA) });
	const [run] = await untilRuns(w, id, settled);
	assert.deepEqual([run!.run, run!.status], [`due-${local}`, "delivered"]);
	await untilNext(id, moment(local, JAKARTA, 1));

	travel(link, PARIS);
	// The same time on the clock comes again in Paris today, some hours from now: it is tomorrow's that is next.
	await untilNext(id, moment(local, PARIS, 1));
	assert.ok(moment(local, PARIS) > Date.now());
	// Also for who changes it or switches it off and on meanwhile.
	await holding(w, id, async (ref, ctx) => {
		await ref.change!({ prompt: "Better." }, ctx);
		await ref.switchOn!({ on: false }, ctx);
		await ref.switchOn!({ on: true }, ctx);
	});
	await untilNext(id, moment(local, PARIS, 1));

	travel(link, JAKARTA);
	await untilNext(id, moment(local, JAKARTA, 1));
	await quiet();
	assert.equal((await runsOf(w, id)).length, 1);
	assert.deepEqual(w.t.errors, []);
});

it("goes east past today's time: it runs at once, once, and goes on at the new clock", async () => {
	travel(link, PARIS);
	w = await world();
	const local = localIn(2 * HOUR, PARIS);
	const id = await automation(w, { source: daily(2 * HOUR, PARIS) });
	const once = await automation(w, {
		source: { kind: "schedule", times: { kind: "once", at: local, timeZone: COMPUTER } },
	});
	const fixed = await automation(w, {
		source: { kind: "schedule", times: { kind: "once", at: local, timeZone: PARIS } },
	});
	const strict = await automation(w, {
		source: daily(2 * HOUR, PARIS),
		limits: { perHour: 12, gapSeconds: 0, eventChars: 12_000, catchUpHours: 1 },
	});
	await untilNext(id, moment(local, PARIS));
	await quiet();
	assert.deepEqual(await runsOf(w, id), []);

	travel(link, JAKARTA);
	for (const each of [id, once]) {
		const [run] = await untilRuns(w, each, settled);
		assert.equal(run!.status, "delivered");
		assert.match(run!.summary, /\[Asia\/Jakarta\]$/);
	}
	await untilNext(id, moment(local, JAKARTA, 1));
	// Too late for its own setting: said in its log, never dropped without a word.
	const [missed] = await untilRuns(w, strict, settled);
	assert.deepEqual([missed!.status, missed!.reason], ["skipped", "missed"]);
	await untilNext(fixed, moment(local, PARIS));

	travel(link, PARIS);
	await untilNext(id, moment(local, PARIS, 1));
	await quiet();
	assert.deepEqual([(await runsOf(w, id)).length, (await runsOf(w, once)).length], [1, 1]);
	assert.deepEqual(await runsOf(w, fixed), []);
	assert.deepEqual(w.t.errors, []);
});

it("travels while Pi is off: once back it runs what is due by the new clock, and nothing twice", async () => {
	travel(link, JAKARTA);
	w = await world();
	const ran = localIn(2_000, JAKARTA);
	const west = await automation(w, { source: daily(2_000, JAKARTA) });
	await untilRuns(w, west, settled);
	const local = localIn(2 * HOUR, JAKARTA);
	const still = await automation(w, { source: daily(2 * HOUR, JAKARTA) });

	await restart(() => travel(link, PARIS));
	await untilNext(west, moment(ran, PARIS, 1));
	await untilNext(still, moment(local, PARIS));

	await restart(() => travel(link, JAKARTA));
	await untilNext(still, moment(local, JAKARTA));
	await quiet();
	assert.deepEqual([(await runsOf(w, west)).length, (await runsOf(w, still)).length], [1, 0]);
});

it("tells the page the computer's zone, live, and the next times in it", async () => {
	travel(link, JAKARTA);
	w = await world();
	await as(w, w.owner, async (ctx) => {
		const clock = await ctx.get(ComputerClock, {});
		const mine = await ctx.get(MyAutomations, {});
		const times = { kind: "repeat" as const, rule: "DTSTART:20261201T120000\nRRULE:FREQ=DAILY" };
		for (const zone of [JAKARTA, PARIS]) {
			travel(link, zone);
			await until(clock.timeZone, (now) => now === zone, within(zone, ctx));
			const answer = await mine.times({ times, count: 1 }, ctx);
			assert.ok(answer.kind === "times" && answer.timeZone === zone);
			const shown = Temporal.Instant.fromEpochMilliseconds(answer.times[0]!).toZonedDateTimeISO(zone);
			assert.equal(shown.toPlainTime().toString(), "12:00:00");
		}
	});
});
