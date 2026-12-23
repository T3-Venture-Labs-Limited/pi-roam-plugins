/// <reference lib="esnext.temporal" />
// When a schedule runs, on the server: once at a local time in a zone, or an iCal rule (`DTSTART;TZID=…` and `RRULE`,
// as DSH stores them), read by DSH's own bounded engine (`recurrence/`). Times are wall-clock times of the zone: a
// daily 09:00 stays 09:00 over a daylight saving change. A local time that doesn't exist that night (the clock jumps
// over it) is skipped; one that exists twice runs at the first.
//
// A schedule that follows the computer names no zone: once with `COMPUTER` for its zone, or a rule whose `DTSTART` is a
// plain local time (iCal's "floating" time). It is read as what a clock on the wall shows, and `here`, the zone that
// clock is in now, says when that is. So when the computer's zone changes, its next time stays the same date and time
// on the clock (`moved`): one already run is never next again, and one the clock jumped past is due at once.

import { canonicalizeTimeZone, resolveLocalInstant } from "./recurrence/instant.ts";
import { RRule } from "./recurrence/rrule.ts";
import { COMPUTER, followsComputer } from "./schedule-form.ts";

/** A schedule as it is stored: once, or repeating by an iCal rule. */
export type ScheduleTimes =
	| { readonly kind: "once"; readonly at: string; readonly timeZone: string }
	| { readonly kind: "repeat"; readonly rule: string };

/** A schedule that can't be read, with why in words for people and agents. */
export class ScheduleError extends Error {}

/** A local date and time as a schedule writes it (`2026-12-24T09:00`, seconds optional). */
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** A schedule read: its zone, its first time after a moment, and what is due at one. */
export type ReadSchedule = {
	/** The zone its times are in: its own, or the computer's now. */
	readonly timeZone: string;
	/** It follows the computer's zone. */
	readonly follows: boolean;
	/** The schedule as stored: its rule trimmed, its zone's canonical name. */
	readonly stored: ScheduleTimes;
	/** Its first time strictly after `after` (epoch ms), if it has one. */
	next(after: number): number | undefined;
	/** With `saved` its first time not run yet, due by `now`: its newest time due by `now`, and the one after. */
	due(saved: number, now: number): { readonly at: number; readonly next: number | undefined };
	/** `saved`, its next time while the computer was in zone `from`, now that it is in this one. */
	moved(saved: number, from: string): number | undefined;
	/** What names its run at `at`: the same name is the same run, whatever the zone was. */
	run(at: number): string;
};

/** Reads `schedule` on a computer in zone `here`; throws `ScheduleError` for one that names no real zone, time or rule. */
export function readSchedule(schedule: ScheduleTimes, here: string): ReadSchedule {
	if (schedule.kind === "once") return readOnce(schedule.at, schedule.timeZone, here);
	return followsComputer(schedule.rule) ? readFollowing(schedule.rule, here) : readRule(schedule.rule);
}

/** A fixed schedule's parts that say it is one: its times are moments, whatever the computer's zone. */
const FIXED = {
	follows: false,
	moved: (saved: number) => saved,
	run: (at: number) => `due-${at}`,
} as const;

function readOnce(at: string, zone: string, here: string): ReadSchedule {
	const follows = zone === COMPUTER;
	const timeZone = follows ? here : zoneOf(zone);
	const match = LOCAL.exec(at.trim());
	if (match === null) throw new ScheduleError("the time must be a local date and time like 2026-12-24T09:00");
	const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0)) as [
		number,
		number,
		number,
		number,
		number,
		number,
	];
	const local = { year, month, day, hour, minute, second, millisecond: 0 };
	let instant: number | undefined;
	try {
		instant = resolveLocalInstant(local, timeZone);
	} catch {
		throw new ScheduleError(`${at} is no real date and time`);
	}
	// The computer may come to a zone whose clock jumps over it: it then runs right after the jump, not never.
	if (follows) instant ??= Temporal.PlainDateTime.from(local).toZonedDateTime(timeZone).epochMilliseconds;
	if (instant === undefined)
		throw new ScheduleError(`${at} doesn't exist in ${timeZone}: the clock jumps over it that day`);
	const only = instant;
	return {
		...FIXED,
		timeZone,
		follows,
		stored: {
			kind: "once",
			at: second === 0 ? match[0].slice(0, 16) : match[0],
			timeZone: follows ? COMPUTER : timeZone,
		},
		next: (after) => (only > after ? only : undefined),
		due: () => ({ at: only, next: undefined }),
		moved: () => only,
	};
}

function readRule(text: string): ReadSchedule {
	const parsed = RRule.parse(text);
	if (parsed.kind === "rejected") throw new ScheduleError(parsed.detail);
	const { rule } = parsed;
	return {
		...FIXED,
		timeZone: rule.timeZone,
		stored: { kind: "repeat", rule: rule.expression },
		next: (after) => {
			const next = rule.next(after);
			return next === undefined ? undefined : Date.parse(next);
		},
		due: (saved, now) => {
			const { occurrenceAt, nextScheduledAt } = rule.resolve(new Date(saved).toISOString(), now);
			return {
				at: Date.parse(occurrenceAt),
				next: nextScheduledAt === undefined ? undefined : Date.parse(nextScheduledAt),
			};
		},
	};
}

/** The most gaps in a row a rule's next time is looked for behind: one that only ever names skipped times has none. */
const MAX_GAPS = 50;

/**
 * Reads a rule of plain local times on a computer in zone `here`. The engine reads it as if it were in UTC, where every
 * local time exists once, so its answers are wall times (`Wall`); `here` turns them into moments.
 */
function readFollowing(text: string, here: string): ReadSchedule {
	const lines = text.replaceAll("\r\n", "\n").trim().split("\n");
	if (/;?UNTIL=\d{8}T\d{6}Z/.test(text))
		throw new ScheduleError(
			"UNTIL must be a local time like DTSTART, without Z, in a rule that follows this computer",
		);
	const parsed = RRule.parse(lines.map((line) => line.replace(/(\d{8}T\d{6})(?=;|\s*$)/g, "$1Z")).join("\n"));
	if (parsed.kind === "rejected") throw new ScheduleError(parsed.detail);
	const { rule } = parsed;
	/** Its first wall time after `wall` that the clock here shows, as a moment. */
	const after = (wall: Wall): number | undefined => {
		let from = wall;
		for (let gaps = 0; gaps < MAX_GAPS; gaps++) {
			const next = rule.next(from);
			if (next === undefined) return undefined;
			const at = momentOf(Date.parse(next), here);
			if (at !== undefined) return at;
			from = gapEnd(Date.parse(next), here) - 1;
		}
		return undefined;
	};
	return {
		timeZone: here,
		follows: true,
		stored: { kind: "repeat", rule: rule.expression.replace(/(\d{8}T\d{6})Z/g, "$1") },
		next: (at) => after(latestWall(at, here)),
		due: (saved, now) => {
			const first = wallOf(saved, here);
			const last = Math.max(latestWall(now, here), first);
			for (let until = last; until > first; ) {
				const wall = Date.parse(rule.resolve(new Date(first).toISOString(), until).occurrenceAt);
				const at = momentOf(wall, here);
				if (at !== undefined) return { at, next: after(last) };
				until = wall - 1;
			}
			return { at: saved, next: after(last) };
		},
		moved: (saved, from) => {
			const wall = wallOf(saved, from);
			return momentOf(wall, here) ?? after(wall);
		},
		run: (at) => `due-${plain(wallOf(at, here)).toString({ smallestUnit: "second" })}`,
	};
}

/** What a clock on the wall shows, as epoch ms of that date and time in UTC. */
type Wall = number;

const zoned = (at: number, zone: string) => Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone);
const plain = (wall: Wall) => zoned(wall, "UTC").toPlainDateTime();
const asWall = (local: Temporal.PlainDateTime): Wall => local.toZonedDateTime("UTC").epochMilliseconds;

/** What the clock of `zone` shows at `at`. */
const wallOf = (at: number, zone: string): Wall => asWall(zoned(at, zone).toPlainDateTime());

/** When the clock of `zone` first shows `wall`; `undefined`: it jumps over it. */
const momentOf = (wall: Wall, zone: string): number | undefined => resolveLocalInstant(plain(wall), zone);

/** What the clock of `zone` shows right after it jumped over `wall`. */
function gapEnd(wall: Wall, zone: string): Wall {
	const jumped = plain(wall).toZonedDateTime(zone, { disambiguation: "later" }).getTimeZoneTransition("previous");
	return Math.max(jumped === null ? 0 : asWall(jumped.toPlainDateTime()), wall + 1);
}

/** The latest the clock of `zone` has shown by `at`: while it shows an hour for the second time, that hour's end. */
function latestWall(at: number, zone: string): Wall {
	const now = zoned(at, zone);
	const wall = asWall(now.toPlainDateTime());
	const first = momentOf(wall, zone);
	if (first === undefined || first === at) return wall;
	const back = now.getTimeZoneTransition("previous");
	return back === null ? wall : Math.max(wall, wallOf(back.epochMilliseconds - 1, zone));
}

/** `zone`'s canonical name; throws for a name that is no zone. */
function zoneOf(zone: string): string {
	const read = canonicalizeTimeZone(zone);
	if (read.kind === "rejected")
		throw new ScheduleError(`"${zone}" is no time zone: use a name like Asia/Jakarta, Europe/Berlin or UTC`);
	return read.timeZone;
}

/** The next `count` times of `schedule` after `after` (epoch ms) on a computer in `here`, fewer when it ends. */
export function nextTimes(schedule: ScheduleTimes, after: number, count: number, here: string): number[] {
	const read = readSchedule(schedule, here);
	const times: number[] = [];
	for (let at = after; times.length < count; ) {
		const next = read.next(at);
		if (next === undefined) break;
		times.push(next);
		at = next;
	}
	return times;
}

/** `at` (epoch ms) as `timeZone` writes it, with its offset and zone: `2026-12-24T09:00:00+07:00[Asia/Jakarta]`. */
export function zonedText(at: number, timeZone: string): string {
	return Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(timeZone).toString({ smallestUnit: "second" });
}
