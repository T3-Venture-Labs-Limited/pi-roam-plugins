// The calendar's days on a set clock: the times planned are the ones that would start, on the reader's own days.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type AutomationId, AutomationKind, type LogRow, type Source } from "../contract.ts";
import { dateOf } from "../days.ts";
import { nextTimes, readSchedule } from "../engine/schedule.ts";
import { calendarDays, type LogSource } from "../log-read.ts";
import { logRowOf } from "../log-store.ts";
import type { StoredAutomation } from "../store.ts";

const ID = ids.thing("a1", AutomationKind) as AutomationId;
type Times = Extract<Source, { kind: "schedule" }>["times"];
const rule = (text: string, start = "20261101T090000"): Times => ({
	kind: "repeat",
	rule: `DTSTART${start.includes(":") ? start : `:${start}`}\nRRULE:FREQ=${text}`,
});

/** The days from `from` on, at `now` on a computer in `here`, of one schedule and the log's `rows`. */
async function days(
	times: Times,
	{
		now,
		from,
		count = 7,
		here = "Europe/Paris",
		zone = here,
		rows = [],
		ran = [],
		enabled = true,
	}: {
		now: string;
		from: string;
		count?: number;
		here?: string;
		zone?: string;
		rows?: readonly LogRow[];
		ran?: readonly string[];
		enabled?: boolean;
	},
) {
	const moment = Date.parse(now);
	const [nextAt = 0] = nextTimes(times, moment, 1, here);
	const row = {
		automation: ID,
		enabled,
		nextAt,
		settings: { source: { kind: "schedule", times } },
	} as unknown as StoredAutomation;
	const source: LogSource = {
		log: { page: async () => ({ items: [...rows] }), count: async () => 0 } as unknown as LogSource["log"],
		automations: new Map([[ID, row]]),
		ran: async (_automation, run) => ran.includes(run),
		here,
		worked: new Map(),
		now: moment,
	};
	return calendarDays(source, [ID], { from, count, timeZone: zone }, context as never);
}
const clock = (at: number, zone: string) =>
	new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(at);
const planned = (all: Awaited<ReturnType<typeof days>>, zone = "Europe/Paris") =>
	all.flatMap((day) => day.planned.map((time) => `${day.date} ${clock(time.at, zone)}`));

it("plans a daily time at the same hour over both changes of summer time", async () => {
	const spring = await days(rule("DAILY"), { now: "2027-03-20T12:00:00Z", from: "2027-03-27", count: 3 });
	assert.deepEqual(planned(spring), ["2027-03-27 09:00", "2027-03-28 09:00", "2027-03-29 09:00"]);
	const autumn = await days(rule("DAILY"), { now: "2027-10-20T12:00:00Z", from: "2027-10-30", count: 3 });
	assert.deepEqual(planned(autumn), ["2027-10-30 09:00", "2027-10-31 09:00", "2027-11-01 09:00"]);
	// A time the clock jumps over has no run that day, and none on the calendar.
	const jumped = await days(rule("DAILY", "20261101T023000"), {
		now: "2027-03-20T12:00:00Z",
		from: "2027-03-27",
		count: 3,
	});
	assert.deepEqual(planned(jumped), ["2027-03-27 02:30", "2027-03-29 02:30"]);
});

it("shows a fixed zone's time on the reader's own day, and the computer's to a reader elsewhere", async () => {
	const evening = rule("WEEKLY;BYDAY=MO", ";TZID=America/New_York:20261102T200000");
	const inJakarta = await days(evening, { now: "2026-12-20T00:00:00Z", from: "2026-12-21", here: "Asia/Jakarta" });
	assert.deepEqual(planned(inJakarta, "Asia/Jakarta"), ["2026-12-22 08:00"]);
	const phone = await days(rule("DAILY"), {
		now: "2026-12-20T00:00:00Z",
		from: "2026-12-21",
		count: 1,
		here: "Asia/Jakarta",
		zone: "Europe/Paris",
	});
	assert.deepEqual(planned(phone), ["2026-12-21 03:00"]);
});

it("plans nothing behind now, nothing twice today, nothing while off, and once what comes once", async () => {
	const at = { now: "2026-12-22T09:30:00Z", from: "2026-12-21" };
	assert.deepEqual(planned(await days(rule("DAILY"), at)).slice(0, 2), ["2026-12-23 09:00", "2026-12-24 09:00"]);
	// Flown west: today's time comes again on the clock, and ran already.
	const [again] = nextTimes(rule("DAILY"), Date.parse("2026-12-22T07:00:00Z"), 1, "Europe/Paris");
	const name = readSchedule(rule("DAILY"), "Europe/Paris").run(again!);
	const west = await days(rule("DAILY"), { ...at, now: "2026-12-22T07:00:00Z", ran: [name] });
	assert.equal(planned(west)[0], "2026-12-23 09:00");
	assert.deepEqual(planned(await days(rule("DAILY"), { ...at, enabled: false })), []);
	const once: Times = { kind: "once", at: "2026-12-24T18:00", timeZone: "computer" };
	assert.deepEqual(planned(await days(once, at)), ["2026-12-24 18:00"]);
});

it("counts every planned time of a month of one every five minutes, now and eleven months ahead, quickly", async () => {
	const often = rule("MINUTELY;INTERVAL=5", "20261101T000000");
	for (const from of ["2026-12-28", "2027-11-01"]) {
		const started = performance.now();
		const all = await days(often, { now: "2026-12-22T12:00:00Z", from, count: 42 });
		const took = performance.now() - started;
		assert.ok(took < 500, `${Math.round(took)} ms`);
		assert.ok(
			all.every((day) => day.planned.length === 0 && day.many[0]!.planned === 288),
			from,
		);
	}
	const year = await days(rule("DAILY"), { now: "2026-12-22T12:00:00Z", from: "2027-12-20", count: 7 });
	assert.deepEqual(planned(year), ["2027-12-20 09:00", "2027-12-21 09:00", "2027-12-22 09:00", "2027-12-23 09:00"]);
});

it("keeps a run in the day it belongs to: a skipped one on its planned time, a late one when it ran", async () => {
	const run = (at: string, due: string, status: "skipped" | "delivered") =>
		logRowOf(ID, {
			run: `due-${due}`,
			at: Date.parse(at) as never,
			source: "schedule",
			status,
			reason: status === "skipped" ? "missed" : "",
			summary: `${due}+01:00[Europe/Paris]`,
			bytes: 0,
			session: "" as never,
			error: "",
			test: false,
		});
	const skipped = run("2026-12-21T10:00:00Z", "2026-12-19T09:00:00", "skipped");
	const late = run("2026-12-21T10:00:00Z", "2026-12-21T09:00:00", "delivered");
	assert.equal(dateOf(skipped.at, "Europe/Paris"), "2026-12-19");
	assert.equal(clock(skipped.at, "Europe/Paris"), "09:00");
	assert.deepEqual([clock(late.at, "Europe/Paris"), clock(late.dueAt, "Europe/Paris")], ["11:00", "09:00"]);
	const all = await days(rule("DAILY"), { now: "2026-12-22T09:30:00Z", from: "2026-12-19", rows: [skipped, late] });
	assert.deepEqual(
		all.filter((day) => day.runs.length > 0).map((day) => day.date),
		["2026-12-19", "2026-12-21"],
	);
});

it("takes past and planned together for one line", async () => {
	const every = rule("HOURLY;INTERVAL=3", "20261101T000000");
	const rows = [0, 3, 6, 9].map((hour) =>
		logRowOf(ID, {
			run: `due-${hour}`,
			at: Date.parse(`2026-12-22T0${hour}:00:00+01:00`) as never,
			source: "schedule",
			status: "delivered",
			reason: "",
			summary: "",
			bytes: 0,
			session: "" as never,
			error: "",
			test: false,
		}),
	);
	const [today] = await days(every, { now: "2026-12-22T09:30:00Z", from: "2026-12-22", count: 1, rows });
	assert.deepEqual([today!.runs.length, today!.planned.length], [0, 0]);
	assert.deepEqual([today!.many[0]!.running, today!.many[0]!.planned], [4, 4]);
});
