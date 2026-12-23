/// <reference lib="esnext.temporal" />
// Schedules that follow the computer's time zone: their times on its clock, over daylight saving and over trips; how
// the zone is read; the simple choices and rules without a zone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { computerZone, FAKES } from "../clock.ts";
import { nextTimes, type ReadSchedule, readSchedule, ScheduleError, type ScheduleTimes } from "../engine/schedule.ts";
import {
	COMPUTER,
	followingRule,
	followsComputer,
	ruleOf,
	type SimpleRepeat,
	simpleOf,
	zonedRule,
} from "../engine/schedule-form.ts";
import { travel } from "./world.ts";

const JAKARTA = "Asia/Jakarta";
const PARIS = "Europe/Paris";
const at = (text: string) => Date.parse(text);
const iso = (times: readonly number[]) => times.map((time) => new Date(time).toISOString().replace(".000Z", "Z"));
const rule = (text: string) => ({ kind: "repeat" as const, rule: text });
const NOON = rule("DTSTART:20261201T120000\nRRULE:FREQ=DAILY");

describe("times on the computer's clock", () => {
	const cases: readonly [string, ScheduleTimes, string, string, readonly string[]][] = [
		["12:00 in Jakarta", NOON, JAKARTA, "2026-12-22T00:00:00Z", ["2026-12-22T05:00:00Z", "2026-12-23T05:00:00Z"]],
		["12:00 in Paris", NOON, PARIS, "2026-12-22T00:00:00Z", ["2026-12-22T11:00:00Z", "2026-12-23T11:00:00Z"]],
		[
			"12:00 stays 12:00 when summer time starts",
			NOON,
			PARIS,
			"2027-03-27T00:00:00Z",
			["2027-03-27T11:00:00Z", "2027-03-28T10:00:00Z", "2027-03-29T10:00:00Z"],
		],
		[
			"12:00 stays 12:00 when it ends",
			NOON,
			PARIS,
			"2027-10-30T00:00:00Z",
			["2027-10-30T10:00:00Z", "2027-10-31T11:00:00Z", "2027-11-01T11:00:00Z"],
		],
		[
			"a time the clock jumps over has no run that night",
			rule("DTSTART:20270301T023000\nRRULE:FREQ=DAILY"),
			PARIS,
			"2027-03-27T00:00:00Z",
			["2027-03-27T01:30:00Z", "2027-03-29T00:30:00Z"],
		],
		[
			"a time the clock shows twice runs at the first",
			rule("DTSTART:20270301T023000\nRRULE:FREQ=DAILY"),
			PARIS,
			"2027-10-30T12:00:00Z",
			["2027-10-31T00:30:00Z", "2027-11-01T01:30:00Z"],
		],
		[
			"and not again while it shows it for the second time",
			rule("DTSTART:20270301T023000\nRRULE:FREQ=DAILY"),
			PARIS,
			"2027-10-31T01:10:00Z",
			["2027-11-01T01:30:00Z"],
		],
		[
			"weekdays",
			rule("DTSTART:20261201T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"),
			PARIS,
			"2026-12-25T12:00:00Z",
			["2026-12-28T08:30:00Z", "2026-12-29T08:30:00Z"],
		],
		[
			"until a local time",
			rule("DTSTART:20261201T120000\nRRULE:FREQ=DAILY;UNTIL=20261223T120000"),
			JAKARTA,
			"2026-12-22T00:00:00Z",
			["2026-12-22T05:00:00Z", "2026-12-23T05:00:00Z"],
		],
		[
			"once",
			{ kind: "once", at: "2026-12-24T09:00", timeZone: COMPUTER },
			PARIS,
			"2026-12-22T00:00:00Z",
			["2026-12-24T08:00:00Z"],
		],
		[
			"once at a time the clock jumps over: right after it, not never",
			{ kind: "once", at: "2027-03-28T02:30", timeZone: COMPUTER },
			PARIS,
			"2026-12-22T00:00:00Z",
			["2027-03-28T01:30:00Z"],
		],
	];
	for (const [name, schedule, here, from, expected] of cases)
		it(name, () => {
			assert.deepEqual(iso(nextTimes(schedule, at(from), expected.length, here)), expected);
			const read = readSchedule(schedule, here);
			assert.deepEqual([read.follows, read.timeZone, read.stored], [true, here, schedule]);
		});

	it("ends with its rule, and gives up on one that only names skipped times", () => {
		const twice = rule("DTSTART:20261201T120000\nRRULE:FREQ=DAILY;COUNT=2");
		assert.equal(nextTimes(twice, at("2026-11-01T00:00:00Z"), 5, PARIS).length, 2);
		const never = rule("DTSTART:20270328T023000\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
		const start = performance.now();
		assert.deepEqual(nextTimes(never, at("2026-11-01T00:00:00Z"), 1, PARIS), []);
		assert.ok(performance.now() - start < 2_000);
		assert.equal(nextTimes(never, at("2026-11-01T00:00:00Z"), 1, JAKARTA).length, 1);
	});

	it("finds the newest due time behind a skipped one, or in the hour that comes twice", () => {
		const read = readSchedule(rule("DTSTART:20270301T023000\nRRULE:FREQ=DAILY"), PARIS);
		// Off from the 26th; the 28th has no 02:30.
		const gap = read.due(at("2027-03-26T01:30:00Z"), at("2027-03-28T10:00:00Z"));
		assert.deepEqual(iso([gap.at, gap.next!]), ["2027-03-27T01:30:00Z", "2027-03-29T00:30:00Z"]);
		// 02:10 for the second time: 02:30 was due at its first.
		const twice = read.due(at("2027-10-31T00:30:00Z"), at("2027-10-31T01:10:00Z"));
		assert.deepEqual(iso([twice.at, twice.next!]), ["2027-10-31T00:30:00Z", "2027-11-01T01:30:00Z"]);
	});

	it("refuses an end that is a moment in a rule of local times", () => {
		assert.throws(
			() => readSchedule(rule("DTSTART:20261201T120000\nRRULE:FREQ=DAILY;UNTIL=20261223T120000Z"), PARIS),
			(error) => error instanceof ScheduleError && /without Z/.test(error.message),
		);
	});
});

/**
 * A computer that runs `schedule` from `start`, looking every minute, its zone changed as `trips` say (as `store.ts`
 * does it): each run as what the clock on its wall showed for it, and how late it was in minutes.
 */
function runsOver(schedule: ScheduleTimes, start: string, end: string, trips: readonly (readonly [string, string])[]) {
	let zone = trips[0]![1];
	let read: ReadSchedule = readSchedule(schedule, zone);
	let next = read.next(at(start));
	const runs: string[] = [];
	for (let now = at(start); now <= at(end); now += 60_000) {
		const here = trips.findLast(([when]) => at(when) <= now)?.[1] ?? zone;
		if (here !== zone) {
			read = readSchedule(schedule, here);
			next = next === undefined ? undefined : read.moved(next, zone);
			zone = here;
		}
		if (next === undefined || next > now) continue;
		const due = read.due(next, now);
		runs.push(`${read.run(due.at).slice("due-".length)} ${zone} +${(now - due.at) / 60_000}`);
		next = due.next;
	}
	return runs;
}

describe("a trip", () => {
	it("Jakarta to Paris and back: 12:00 on each day's clock, never twice, none lost", () => {
		const runs = runsOver(NOON, "2026-12-20T00:00:00Z", "2026-12-28T00:00:00Z", [
			["2026-12-20T00:00:00Z", JAKARTA],
			// 13:00 in Jakarta, 07:00 in Paris: the 22nd's 12:00 ran an hour ago, and would come again in five.
			["2026-12-22T06:00:00Z", PARIS],
			// 08:00 in Paris, 14:00 in Jakarta: the 25th's 12:00 was jumped over, two hours ago.
			["2026-12-25T07:00:00Z", JAKARTA],
		]);
		assert.deepEqual(runs, [
			"2026-12-20T12:00:00 Asia/Jakarta +0",
			"2026-12-21T12:00:00 Asia/Jakarta +0",
			"2026-12-22T12:00:00 Asia/Jakarta +0",
			"2026-12-23T12:00:00 Europe/Paris +0",
			"2026-12-24T12:00:00 Europe/Paris +0",
			"2026-12-25T12:00:00 Asia/Jakarta +120",
			"2026-12-26T12:00:00 Asia/Jakarta +0",
			"2026-12-27T12:00:00 Asia/Jakarta +0",
		]);
	});

	it("runs once a date whatever the hour the zone changes, there and back within a day too", () => {
		for (let hour = 0; hour < 24; hour++) {
			const change = new Date(at("2026-12-22T00:00:00Z") + hour * 3_600_000).toISOString();
			const back = new Date(at(change) + 7 * 3_600_000).toISOString();
			for (const [there, home] of [
				[JAKARTA, PARIS],
				[PARIS, JAKARTA],
			] as const) {
				const runs = runsOver(NOON, "2026-12-19T00:00:00Z", "2026-12-27T00:00:00Z", [
					["2026-12-19T00:00:00Z", there],
					[change, home],
					[back, there],
				]);
				const dates = runs.map((run) => run.slice(0, 10));
				const days = ["19", "20", "21", "22", "23", "24", "25", "26"].map((day) => `2026-12-${day}`);
				assert.deepEqual(dates, days, `${there} to ${home} at ${change}`);
			}
		}
	});

	it("keeps each of a day's times apart, also two that are the same moment in two zones", () => {
		// 06:00 in Paris is 12:00 in Jakarta: the change comes right between the two.
		const runs = runsOver(
			rule("DTSTART:20261201T060000\nRRULE:FREQ=DAILY;BYHOUR=6,12"),
			"2026-12-22T00:00:00Z",
			"2026-12-22T20:00:00Z",
			[
				["2026-12-22T00:00:00Z", PARIS],
				["2026-12-22T05:01:00Z", JAKARTA],
			],
		);
		assert.deepEqual(runs, ["2026-12-22T06:00:00 Europe/Paris +0", "2026-12-22T12:00:00 Asia/Jakarta +1"]);
	});

	it("moves a time still to come that the new zone's clock jumps over to the next", () => {
		const read = readSchedule(rule("DTSTART:20270301T023000\nRRULE:FREQ=DAILY"), PARIS);
		assert.deepEqual(iso([read.moved(at("2027-03-27T19:30:00Z"), JAKARTA)!]), ["2027-03-29T00:30:00Z"]);
	});

	it("leaves a schedule with its own zone, and an interval, alone", () => {
		for (const text of [
			"DTSTART;TZID=Asia/Jakarta:20261201T120000\nRRULE:FREQ=DAILY",
			"DTSTART:20261201T120000Z\nRRULE:FREQ=HOURLY;INTERVAL=2",
		]) {
			const read = readSchedule(rule(text), PARIS);
			assert.equal(read.follows, false);
			assert.equal(read.moved(at("2026-12-22T05:00:00Z"), JAKARTA), at("2026-12-22T05:00:00Z"));
		}
	});
});

describe("choices and rules without a zone", () => {
	const now = at("2026-12-22T23:30:00Z");
	const choices: readonly SimpleRepeat[] = [
		{ every: "day", time: "09:00", timeZone: COMPUTER },
		{ every: "weekday", time: "12:00", timeZone: COMPUTER },
		{ every: "week", days: ["MO", "SU"], time: "18:30", timeZone: COMPUTER },
	];
	for (const choice of choices)
		it(`${JSON.stringify(choice)} is its rule, and back`, () => {
			const text = ruleOf(choice, now);
			assert.equal(followsComputer(text), true);
			assert.deepEqual(simpleOf(text), choice);
		});
	it("a new one may still run today, in whatever zone", () => {
		const text = ruleOf({ every: "day", time: "23:59", timeZone: COMPUTER }, now);
		for (const zone of ["Pacific/Kiritimati", JAKARTA, PARIS, "Pacific/Pago_Pago"]) {
			const [next] = nextTimes(rule(text), now, 1, zone);
			assert.ok(next! - now <= 86_400_000, zone);
		}
	});
	it("a rule drops its zone and takes one, its times of day as they were", () => {
		const fixed = "DTSTART;TZID=Asia/Jakarta:20261113T100000\nRRULE:FREQ=DAILY;UNTIL=20270101T030000Z";
		const following = "DTSTART:20261113T100000\nRRULE:FREQ=DAILY;UNTIL=20270101T100000";
		assert.equal(followingRule(fixed), following);
		assert.equal(zonedRule(following, JAKARTA), fixed);
		assert.equal(followingRule(following), following);
		assert.equal(
			followingRule("DTSTART:20261113T100000Z\nRRULE:FREQ=DAILY"),
			"DTSTART:20261113T100000\nRRULE:FREQ=DAILY",
		);
	});
});

describe("the computer's zone", () => {
	const folder = mkdtempSync(join(tmpdir(), "automations-clock-"));
	const link = join(folder, "localtime");
	beforeEach(() => {
		process.env[FAKES.localtime] = link;
	});
	afterEach(() => {
		delete process.env[FAKES.localtime];
	});
	after(() => rmSync(folder, { recursive: true, force: true }));
	const own = Intl.DateTimeFormat().resolvedOptions().timeZone;

	it("is what the system's link names now, not what this program started with", () => {
		for (const zone of [JAKARTA, PARIS, "Europe/Berlin", JAKARTA]) {
			travel(link, zone);
			assert.equal(computerZone(), zone);
			assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, own);
		}
		travel(link, "Etc/UTC");
		assert.equal(computerZone(), "UTC");
	});
	it("stays the known one while the link is missing, and falls back to the program's own", () => {
		unlinkSync(link);
		assert.equal(computerZone(JAKARTA), JAKARTA);
		assert.equal(computerZone(), own);
		travel(link, "Nowhere/Land");
		assert.equal(computerZone(JAKARTA), own);
		unlinkSync(link);
		writeFileSync(link, "TZif");
		assert.equal(computerZone(JAKARTA), own);
	});
	it("is the one `date` shows on this machine", () => {
		delete process.env[FAKES.localtime];
		const { TZ: _, ...env } = process.env;
		const offset = execFileSync("date", ["+%:z"], { env, encoding: "utf8" }).trim();
		const now = Temporal.Now.instant().toZonedDateTimeISO(computerZone());
		assert.equal(now.offset, offset);
	});
});
