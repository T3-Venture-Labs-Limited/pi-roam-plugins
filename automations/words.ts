// An automation in words, for the list, its page and the transcript: when it starts, how its runs went.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { ListedAutomation, LogRow, Outcome, RunRow, Source, Status } from "./contract.ts";
import { COMPUTER, followsComputer, simpleOf, WEEKDAYS } from "./engine/schedule-form.ts";
import { messages } from "./messages.ts";

/** The reader's own time zone, now: a page stays open while its computer travels. */
export const myZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A time of day as all of Pi shows it: 24 hours, in every language. */
const CLOCK = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

/** When `source` starts a run, one line. */
export function whenText(source: Source, language: string): MessageData {
	switch (source.kind) {
		case "webhook":
			return messages.message("waitsHook");
		case "file":
			return messages.message("waitsFile", source.pattern, source.folder);
		case "composio":
			return messages.message("byComposio");
		case "schedule": {
			const { times } = source;
			if (times.kind === "once")
				return messages.message(
					"onceText",
					times.timeZone === COMPUTER
						? localText(times.at, language)
						: `${localText(times.at, language)} (${times.timeZone})`,
				);
			const simple = simpleOf(times.rule);
			switch (simple?.every) {
				case "day":
					return messages.message("everyDay", simple.time);
				case "weekday":
					return messages.message("everyWeekday", simple.time);
				case "week":
					return messages.message("everyWeek", dayNames(simple.days, language), simple.time);
				case "minutes":
					return messages.message("everyMinutesText", simple.count);
				case "hours":
					return messages.message("everyHoursText", simple.count);
				default:
					return messages.message("ruleText");
			}
		}
	}
}

/** How often one that runs many times a day does, in a few words. */
export function oftenText(source: Source | undefined): MessageData {
	const simple =
		source?.kind === "schedule" && source.times.kind === "repeat" ? simpleOf(source.times.rule) : undefined;
	if (simple?.every === "minutes") return messages.message("oftenMinutes", simple.count);
	if (simple?.every === "hours") return messages.message("oftenHours", simple.count);
	return messages.message("oftenDay");
}

/** The days' names in `language` ("Mon, Thu"). */
export function dayNames(days: readonly (typeof WEEKDAYS)[number][], language: string, long = false): string {
	const format = new Intl.DateTimeFormat(language, { weekday: long ? "long" : "short", timeZone: "UTC" });
	// 5 January 2026 is a Monday.
	const names = days.map((day) => format.format(Date.UTC(2026, 0, 5 + WEEKDAYS.indexOf(day))));
	return new Intl.ListFormat(language, { type: "unit", style: "short" }).format(names);
}

/** A local date and time as written (`2026-12-24T09:00`), in `language`. */
function localText(at: string, language: string): string {
	const wall = Date.parse(`${at}Z`);
	if (Number.isNaN(wall)) return at;
	return new Intl.DateTimeFormat(language, {
		day: "numeric",
		month: "short",
		year: "numeric",
		...CLOCK,
		timeZone: "UTC",
	}).format(wall);
}

/**
 * The zone the times of `source` are in, where it isn't the reader's: shown with them. `computer`: the zone this
 * computer is in now, for those that follow it (`undefined`: not known yet).
 */
export function zoneOf(source: Source | undefined, computer: string | undefined): string | undefined {
	if (source?.kind !== "schedule") return undefined;
	const { times } = source;
	const follows = times.kind === "once" ? times.timeZone === COMPUTER : followsComputer(times.rule);
	const own = times.kind === "once" ? times.timeZone : /^DTSTART;TZID=([^:;]+):/.exec(times.rule)?.[1];
	const zone = follows ? computer || undefined : own;
	return zone === myZone() ? undefined : zone;
}

/**
 * `at` as the reader's own clock shows it ("Tue, 22 Dec, 09:00"), or the clock of `timeZone`, said with it unless `bare`; the year
 * where it isn't this one.
 */
export function atText(at: number, language: string, timeZone?: string, zone: "said" | "bare" = "said"): string {
	const year = new Date(at).getFullYear() === new Date().getFullYear() ? {} : ({ year: "numeric" } as const);
	const text = new Intl.DateTimeFormat(language, {
		weekday: "short",
		day: "numeric",
		month: "short",
		...CLOCK,
		...year,
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(at);
	return timeZone === undefined || zone === "bare" ? text : `${text} (${timeZone})`;
}

/** Why a run didn't go ahead; `undefined`: nothing to say. */
export function reasonText({ status, reason }: Pick<RunRow, "status" | "reason">): MessageData | undefined {
	if (status === "rejected") return messages.message("reasonProof");
	switch (reason) {
		case "duplicate":
			return messages.message("reasonDuplicate");
		case "off":
			return messages.message("reasonOff");
		case "paused":
			return messages.message("reasonPaused");
		case "filtered":
			return messages.message("reasonFiltered");
		case "min-interval":
		case "rate-limited":
		case "global-rate-limited":
			return messages.message("reasonLimit");
		case "missed":
			return messages.message("reasonMissed");
		case "gone":
			return messages.message("reasonGone");
		default:
			return undefined;
	}
}

/** How a run in the log stands, in a word. */
export const outcomeText = (outcome: Outcome): MessageData => messages.message(OUTCOME_TEXTS[outcome]);

const OUTCOME_TEXTS = {
	starting: "outStarting",
	running: "outRunning",
	waiting: "outWaiting",
	done: "outDone",
	failed: "outFailed",
	stopped: "outStopped",
	lost: "outLost",
	started: "outStarted",
	skipped: "outSkipped",
	refused: "outRefused",
	ignored: "outIgnored",
} as const satisfies Record<Outcome, string>;

/** What started a run. */
export const startedText = ({ byHand, source }: Pick<LogRow, "byHand" | "source">): MessageData =>
	messages.message(
		byHand
			? "startedHand"
			: source === "file"
				? "startedFile"
				: source === "schedule"
					? "startedSchedule"
					: "startedWebhook",
	);

/** Why a run in the log ended as it did, beyond its word; a text as it came, or one of ours. */
export function whyText({
	outcome,
	reason,
	error,
}: Pick<LogRow, "outcome" | "reason" | "error">): MessageData | string | undefined {
	if (outcome === "failed") {
		if (reason === "no_model") return messages.message("noModel");
		if (reason === "turn_limit") return messages.message("turnLimit");
		return error !== "" ? error : reason === "" ? undefined : messages.message("brokeOff");
	}
	if (outcome === "refused") return messages.message("reasonProof");
	return reasonText({ status: "skipped", reason });
}

/** How long a run took. */
export function tookText(ms: number): MessageData {
	const seconds = Math.max(1, Math.round(ms / 1_000));
	if (seconds < 60) return messages.message("tookSeconds", seconds);
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return messages.message("tookMinutes", minutes);
	return messages.message("tookHours", Math.floor(minutes / 60), minutes % 60);
}

/** The time of day `at`, on the reader's clock. */
export const clockText = (at: number, language: string): string => new Intl.DateTimeFormat(language, CLOCK).format(at);

/** The date the reader's clock shows at `at` (`2026-12-22`). */
export function dateAt(at: number): string {
	const day = new Date(at);
	return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

/** Midnight of `date` on the reader's clock, `add` days on. */
export function midnight(date: string, add = 0): Date {
	const [year, month, day] = date.split("-").map(Number) as [number, number, number];
	return new Date(year, month - 1, day + add);
}

/** `date`, `add` days on. */
export const daysOn = (date: string, add: number): string => dateAt(midnight(date, add).getTime());

/** `date` in words, `today` among them ("Today", "Sunday 20 December"; the year where it isn't this one). */
export function dayText(date: string, today: string, language: string): MessageData | string {
	if (date === today) return messages.message("today");
	if (date === daysOn(today, -1)) return messages.message("yesterday");
	if (date === daysOn(today, 1)) return messages.message("tomorrow");
	const year = date.slice(0, 4) === today.slice(0, 4) ? {} : ({ year: "numeric" } as const);
	return new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long", ...year }).format(
		midnight(date),
	);
}

/** Why an automation is off, where it needs saying. */
export function offText(off: Status["off"] | ListedAutomation["off"]): MessageData | undefined {
	switch (off) {
		case "failures":
			return messages.message("offFailures");
		case "finished":
			return messages.message("offFinished");
		case "approval":
			return messages.message("offApproval");
		case "imported":
			return messages.message("offImported");
		case "":
			return undefined;
	}
}
