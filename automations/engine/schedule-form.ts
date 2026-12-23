// The simple schedules people and agents choose (every day, weekday or week at a time, every N minutes or hours) and
// the iCal rule each is stored as. Pure and small: the page's editor and the agents' tools share it. A rule of another
// shape stays what it is and shows as its text.

/** The days of a week as iCal writes them, Monday first. */
export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** A day of the week (see `WEEKDAYS`). */
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * In place of a time zone's name: whatever zone this computer is in, now and after it changes. A rule says it by naming
 * no zone at all (`followsComputer`).
 */
export const COMPUTER = "computer";

/** A repeating schedule in simple terms; `timeZone` a zone's name or `COMPUTER`. */
export type SimpleRepeat =
	| { readonly every: "day" | "weekday"; readonly time: string; readonly timeZone: string }
	| { readonly every: "week"; readonly days: readonly Weekday[]; readonly time: string; readonly timeZone: string }
	| { readonly every: "minutes" | "hours"; readonly count: number };

const WORKDAYS = "MO,TU,WE,TH,FR";

/** A time of day as a schedule takes it (`09:00`). */
export const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** `simple` as an iCal rule starting at `now` (epoch ms): the zone's own date, or UTC for an interval. */
export function ruleOf(simple: SimpleRepeat, now: number): string {
	if ("count" in simple) {
		// An interval counts real time, so it is anchored in UTC: a daylight saving change neither stretches nor repeats it.
		const start = new Date(Math.floor(now / 60_000) * 60_000).toISOString().replace(/[-:]/g, "").slice(0, 15);
		const frequency = simple.every === "minutes" ? "MINUTELY" : "HOURLY";
		return `DTSTART:${start}Z\nRRULE:FREQ=${frequency};INTERVAL=${simple.count}`;
	}
	const [hour, minute] = simple.time.split(":") as [string, string];
	const time = `${hour}${minute}00`;
	const start =
		simple.timeZone === COMPUTER
			? // Two days back is before today in every zone, so its first time may still be today.
				`DTSTART:${localText(now - 2 * DAY_MS, "UTC").slice(0, 8)}T${time}`
			: `DTSTART;TZID=${simple.timeZone}:${startDay(simple.timeZone, time, now)}T${time}`;
	switch (simple.every) {
		case "day":
			return `${start}\nRRULE:FREQ=DAILY`;
		case "weekday":
			return `${start}\nRRULE:FREQ=WEEKLY;BYDAY=${WORKDAYS}`;
		case "week": {
			const { days } = simple;
			return `${start}\nRRULE:FREQ=WEEKLY;BYDAY=${WEEKDAYS.filter((each) => days.includes(each)).join(",")}`;
		}
	}
}

/** What a stored rule says in simple terms, or `undefined` for one of another shape. */
export function simpleOf(rule: string): SimpleRepeat | undefined {
	const match = /^DTSTART(?:;TZID=([^:;]+))?:(\d{8})T(\d{2})(\d{2})(\d{2})(Z?)\s*\r?\n\s*RRULE:(\S+)\s*$/.exec(
		rule.trim(),
	);
	if (match === null) return undefined;
	const [, zone, , hour, minute, second, utc, text] = match;
	const parts = new Map(text!.split(";").map((part) => part.split("=") as [string, string]));
	const frequency = parts.get("FREQ");
	parts.delete("FREQ");
	if (frequency === "MINUTELY" || frequency === "HOURLY") {
		const count = Number(parts.get("INTERVAL") ?? 1);
		parts.delete("INTERVAL");
		return parts.size === 0 ? { every: frequency === "MINUTELY" ? "minutes" : "hours", count } : undefined;
	}
	if (second !== "00") return undefined;
	const timeZone = zone ?? (utc === "Z" ? "UTC" : COMPUTER);
	const byHour = parts.get("BYHOUR") ?? hour!;
	const byMinute = parts.get("BYMINUTE") ?? minute!;
	if (!/^\d{1,2}$/.test(byHour) || !/^\d{1,2}$/.test(byMinute)) return undefined;
	const time = `${byHour.padStart(2, "0")}:${byMinute.padStart(2, "0")}`;
	const byDay = parts.get("BYDAY");
	if (parts.get("INTERVAL") === "1") parts.delete("INTERVAL");
	for (const read of ["BYHOUR", "BYMINUTE", "BYDAY", "WKST"]) parts.delete(read);
	if (parts.get("BYSECOND") === "0") parts.delete("BYSECOND");
	if (parts.size > 0) return undefined;
	if (frequency === "DAILY" && byDay === undefined) return { every: "day", time, timeZone };
	if (frequency !== "WEEKLY" || byDay === undefined) return undefined;
	const days = byDay.split(",");
	if (!days.every((day): day is Weekday => WEEKDAYS.some((each) => each === day))) return undefined;
	const sorted = WEEKDAYS.filter((day) => days.includes(day));
	return sorted.join(",") === WORKDAYS
		? { every: "weekday", time, timeZone }
		: { every: "week", days: sorted, time, timeZone };
}

/** Whether iCal rule `rule` names no zone, and so follows this computer's. */
export function followsComputer(rule: string): boolean {
	return /^\s*DTSTART:\d{8}T\d{6}\s*(?:\n|$)/.test(rule);
}

const START = /DTSTART(?:;TZID=([^:;\s]+))?:(\d{8}T\d{6})(Z?)/;
const UNTIL = /\bUNTIL=(\d{8})T(\d{6})(Z?)/;

/** `rule` without its zone, its dates and times as they are on the clock: it follows this computer from then on. */
export function followingRule(rule: string): string {
	const zone = START.exec(rule)?.[1] ?? "UTC";
	return rule.replace(START, "DTSTART:$2").replace(UNTIL, (all, day: string, time: string, utc: string) => {
		if (utc === "") return all;
		const local = localText(wallMs(`${day}${time}`), zone);
		return `UNTIL=${local.slice(0, 8)}T${local.slice(8)}`;
	});
}

/** `rule`, which follows this computer, kept in `zone` from then on, its dates and times as they are on the clock. */
export function zonedRule(rule: string, zone: string): string {
	return rule
		.replace(START, `DTSTART;TZID=${zone}:$2`)
		.replace(UNTIL, (all, day: string, time: string, utc: string) => {
			if (utc !== "") return all;
			const at = localText(momentOf(`${day}${time}`, zone) ?? wallMs(`${day}${time}`), "UTC");
			return `UNTIL=${at.slice(0, 8)}T${at.slice(8)}Z`;
		});
}

const DAY_MS = 86_400_000;

/**
 * The start date of a rule at `time` (`090000`) made at `now`: the zone's yesterday, so its first time may still be
 * today; a day earlier where the clock jumped over `time` that day (a rule starts at a time that exists).
 */
function startDay(timeZone: string, time: string, now: number): string {
	const days = [1, 2, 3].map((back) => localText(now - back * DAY_MS, timeZone).slice(0, 8));
	return days.find((day) => momentOf(`${day}${time}`, timeZone) !== undefined) ?? days[0]!;
}

/** When the clock of `timeZone` first shows `local` (`20261224090000`), epoch ms; `undefined`: never. */
function momentOf(local: string, timeZone: string): number | undefined {
	const wall = wallMs(local);
	// Offsets are under a day: those of the days around cover both sides of a change.
	return [wall - DAY_MS, wall + DAY_MS]
		.map((near) => wall - (wallMs(localText(near, timeZone)) - near))
		.find((at) => localText(at, timeZone) === local);
}

/** `text` (`20261224090000`) read as if it were UTC, in epoch ms. */
function wallMs(text: string): number {
	const at = (from: number, to: number) => Number(text.slice(from, to));
	return Date.UTC(at(0, 4), at(4, 6) - 1, at(6, 8), at(8, 10), at(10, 12), at(12, 14));
}

/** What the clock of `timeZone` shows at `at` (whole seconds of epoch ms), as `20261224090000`. */
function localText(at: number, timeZone: string): string {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(Math.floor(at / 1000) * 1000);
	const by = new Map(parts.map((part) => [part.type, part.value]));
	return ["year", "month", "day", "hour", "minute", "second"].map((part) => by.get(part as "year")!).join("");
}
