// When schedules run: DSH's rules in their zones, over daylight saving changes both ways, once, by interval, and the
// simple choices as rules and back.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextTimes, readSchedule, ScheduleError, zonedText } from "../engine/schedule.ts";
import { ruleOf, type SimpleRepeat, simpleOf } from "../engine/schedule-form.ts";

const at = (text: string) => Date.parse(text);
const iso = (times: readonly number[]) => times.map((time) => new Date(time).toISOString().replace(".000Z", "Z"));
/** A computer whose zone no fixed schedule may read. */
const HERE = "Pacific/Kiritimati";
const rule = (text: string) => ({ kind: "repeat" as const, rule: text });

describe("next times", () => {
	const cases: readonly [string, Parameters<typeof nextTimes>[0], string, readonly string[]][] = [
		[
			"Jakarta has no daylight saving: 09:00 is always 02:00 UTC",
			rule("DTSTART;TZID=Asia/Jakarta:20261124T090000\nRRULE:FREQ=DAILY"),
			"2027-03-27T12:00:00Z",
			["2027-03-28T02:00:00Z", "2027-03-29T02:00:00Z"],
		],
		[
			"Berlin springs forward: 09:00 stays 09:00, an hour earlier in UTC",
			rule("DTSTART;TZID=Europe/Berlin:20261124T090000\nRRULE:FREQ=DAILY"),
			"2027-03-26T12:00:00Z",
			["2027-03-27T08:00:00Z", "2027-03-28T07:00:00Z", "2027-03-29T07:00:00Z"],
		],
		[
			"Berlin falls back: 09:00 stays 09:00, an hour later in UTC",
			rule("DTSTART;TZID=Europe/Berlin:20261124T090000\nRRULE:FREQ=DAILY"),
			"2027-10-29T12:00:00Z",
			["2027-10-30T07:00:00Z", "2027-10-31T08:00:00Z", "2027-11-01T08:00:00Z"],
		],
		[
			"a time the clock jumps over is skipped that night (New York, 02:30)",
			rule("DTSTART;TZID=America/New_York:20270301T023000\nRRULE:FREQ=DAILY"),
			"2027-03-13T00:00:00Z",
			["2027-03-13T07:30:00Z", "2027-03-15T06:30:00Z"],
		],
		[
			"a time that comes twice runs at the first (New York, 01:30)",
			rule("DTSTART;TZID=America/New_York:20270301T013000\nRRULE:FREQ=DAILY"),
			"2027-11-07T00:00:00Z",
			["2027-11-07T05:30:00Z", "2027-11-08T06:30:00Z"],
		],
		[
			"the southern half changes the other way (Sydney)",
			rule("DTSTART;TZID=Australia/Sydney:20270101T090000\nRRULE:FREQ=DAILY"),
			"2027-04-02T12:00:00Z",
			["2027-04-02T22:00:00Z", "2027-04-03T23:00:00Z"],
		],
		[
			"DSH's weekday rule with its own hour and minute",
			rule("DTSTART;TZID=Asia/Jakarta:20261202T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=30"),
			"2026-12-24T12:00:00Z",
			["2026-12-25T02:30:00Z", "2026-12-28T02:30:00Z"],
		],
		[
			"the last weekday of a month",
			rule("DTSTART;TZID=UTC:20261201T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"),
			"2026-12-01T00:00:00Z",
			["2026-12-31T09:00:00Z", "2027-01-29T09:00:00Z"],
		],
		[
			"an interval counts real time over a change",
			rule("DTSTART:20270328T000000Z\nRRULE:FREQ=HOURLY;INTERVAL=2"),
			"2027-03-28T00:30:00Z",
			["2027-03-28T02:00:00Z", "2027-03-28T04:00:00Z"],
		],
		[
			"a rule that ends has no more times",
			rule("DTSTART:20261201T090000Z\nRRULE:FREQ=DAILY;COUNT=2"),
			"2026-12-01T00:00:00Z",
			["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z"],
		],
		[
			"once, in its zone",
			{ kind: "once", at: "2027-03-28T09:00", timeZone: "Europe/Berlin" },
			"2026-12-01T00:00:00Z",
			["2027-03-28T07:00:00Z"],
		],
	];
	for (const [name, schedule, after, expected] of cases) {
		it(name, () => {
			assert.deepEqual(
				iso(nextTimes(schedule, at(after), Math.max(expected.length, 3), HERE).slice(0, 3)).slice(
					0,
					expected.length,
				),
				expected,
			);
			if (expected.length < 3 && name.includes("ends"))
				assert.equal(nextTimes(schedule, at(after), 5, HERE).length, expected.length);
		});
	}

	it("finds the newest due time without a pile-up, and the one after", () => {
		const daily = readSchedule(rule("DTSTART;TZID=Asia/Jakarta:20261113T100000\nRRULE:FREQ=DAILY"), HERE);
		const { at: due, next } = daily.due(at("2026-12-10T03:00:00Z"), at("2026-12-21T07:59:44Z"));
		assert.deepEqual(iso([due, next!]), ["2026-12-21T03:00:00Z", "2026-12-22T03:00:00Z"]);
	});

	it("writes a time as its zone does", () => {
		assert.equal(zonedText(at("2027-03-28T07:00:00Z"), "Europe/Berlin"), "2027-03-28T09:00:00+02:00[Europe/Berlin]");
	});
});

describe("schedules refused in words", () => {
	const refused = (schedule: Parameters<typeof readSchedule>[0], why: RegExp) =>
		assert.throws(
			() => readSchedule(schedule, HERE),
			(error) => error instanceof ScheduleError && why.test(error.message),
		);
	it("names no zone, no time, a time that doesn't exist, or runs too often", () => {
		refused({ kind: "once", at: "2027-01-01T09:00", timeZone: "Mars/Base" }, /no time zone/);
		refused({ kind: "once", at: "tomorrow", timeZone: "UTC" }, /local date and time/);
		refused({ kind: "once", at: "2027-02-30T09:00", timeZone: "UTC" }, /no real date/);
		refused({ kind: "once", at: "2027-03-28T02:30", timeZone: "Europe/Berlin" }, /jumps over/);
		refused(rule("RRULE:FREQ=DAILY"), /DTSTART/);
		refused(rule("DTSTART:20270101T000000Z\nRRULE:FREQ=SECONDLY"), /60 seconds/);
		refused(rule("DTSTART;TZID=Nowhere/Land:20270101T000000\nRRULE:FREQ=DAILY"), /TZID/);
	});
});

describe("simple schedules", () => {
	const now = at("2026-12-22T01:00:00Z"); // 08:00 in Jakarta
	const simple: readonly [SimpleRepeat, readonly string[]][] = [
		[{ every: "day", time: "09:00", timeZone: "Asia/Jakarta" }, ["2026-12-22T02:00:00Z", "2026-12-23T02:00:00Z"]],
		[{ every: "day", time: "07:00", timeZone: "Asia/Jakarta" }, ["2026-12-23T00:00:00Z", "2026-12-24T00:00:00Z"]],
		[{ every: "weekday", time: "09:00", timeZone: "Asia/Jakarta" }, ["2026-12-22T02:00:00Z", "2026-12-23T02:00:00Z"]],
		[
			{ every: "week", days: ["MO", "SU"], time: "18:30", timeZone: "America/New_York" },
			["2026-12-27T23:30:00Z", "2026-12-28T23:30:00Z"],
		],
		[{ every: "minutes", count: 15 }, ["2026-12-22T01:15:00Z", "2026-12-22T01:30:00Z"]],
		[{ every: "hours", count: 6 }, ["2026-12-22T07:00:00Z", "2026-12-22T13:00:00Z"]],
	];
	for (const [choice, expected] of simple) {
		it(`${JSON.stringify(choice)} is its rule, and back`, () => {
			const text = ruleOf(choice, now);
			assert.deepEqual(iso(nextTimes(rule(text), now, 2, HERE)), expected);
			assert.deepEqual(simpleOf(text), choice);
		});
	}
	it("starts a rule on a day its time exists, the morning after the clock jumped over it", () => {
		const text = ruleOf({ every: "day", time: "02:30", timeZone: "Europe/Berlin" }, at("2027-03-29T10:00:00Z"));
		assert.deepEqual(iso(nextTimes(rule(text), at("2027-03-29T10:00:00Z"), 1, HERE)), ["2027-03-30T00:30:00Z"]);
	});
	it("reads DSH's rules, and leaves another shape as it is", () => {
		assert.deepEqual(
			simpleOf(
				"DTSTART;TZID=Asia/Jakarta:20261202T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=30",
			),
			{ every: "weekday", time: "09:30", timeZone: "Asia/Jakarta" },
		);
		assert.equal(simpleOf("DTSTART;TZID=UTC:20261201T090000\nRRULE:FREQ=MONTHLY;BYMONTHDAY=1"), undefined);
		assert.equal(simpleOf("DTSTART;TZID=UTC:20261201T090000\nRRULE:FREQ=DAILY;COUNT=3"), undefined);
	});
});
