// The editor's form: an automation's settings as the texts and choices a person edits, and back (after ohmydsh's
// packages/triggers `draftFrom` and `toRequest`, MIT, Superdao). Every source's fields are kept while the source is
// switched, so looking at another loses nothing typed. Pure: no React.

import type { Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { SettingsInput, Source, WebhookAuth } from "./contract.ts";
import {
	COMPUTER,
	followingRule,
	followsComputer,
	ruleOf,
	type SimpleRepeat,
	simpleOf,
	TIME,
	WEEKDAYS,
	type Weekday,
	zonedRule,
} from "./engine/schedule-form.ts";

/** How a schedule repeats in the form. */
export const REPEATS = ["day", "weekday", "week", "hours", "minutes", "once", "rule"] as const;

/** How a schedule repeats in the form (see `REPEATS`). */
export type Repeat = (typeof REPEATS)[number];

/** The form's fields. */
export type Draft = {
	readonly kind: Source["kind"];
	readonly repeat: Repeat;
	/** A local date (`2026-12-24`) and time (`09:00`). */
	readonly date: string;
	readonly time: string;
	/** Its times follow this computer's time zone; otherwise they stay in `timeZone`. A rule says it itself. */
	readonly follows: boolean;
	readonly timeZone: string;
	readonly days: readonly Weekday[];
	readonly count: string;
	readonly rule: string;
	readonly auth: WebhookAuth;
	readonly events: string;
	readonly folder: string;
	readonly pattern: string;
	readonly settle: string;
	readonly siblingFile: string;
	readonly siblingField: string;
	readonly siblingEquals: string;
	readonly prompt: string;
	readonly session: "new" | "one";
	readonly location: Location | null;
	readonly model: ModelChoice | null;
	readonly tools: "all" | "read";
	readonly title: string;
	readonly perHour: string;
	readonly gap: string;
	readonly eventChars: string;
	readonly catchUp: string;
};

/** A field that can be wrong, and how. */
export type DraftErrors = { readonly [K in keyof Draft]?: "required" | "number" };

/** `settings` as the form starts from them; `timeZone` and `now` fill what they don't say. */
export function draftOf(settings: SettingsInput, timeZone: string, now: number): Draft {
	const { source, target, limits } = settings;
	const times = source.kind === "schedule" ? source.times : undefined;
	const simple = times?.kind === "repeat" ? simpleOf(times.rule) : undefined;
	const once = times?.kind === "once" ? times : undefined;
	const [date, time] = (once?.at ?? "").split("T") as [string, string | undefined];
	const timed = simple !== undefined && "time" in simple ? simple : undefined;
	const zone = timed?.timeZone ?? once?.timeZone;
	const file = source.kind === "file" ? source : undefined;
	const hook = source.kind === "webhook" ? source : undefined;
	return {
		kind: source.kind,
		repeat: times === undefined ? "day" : once !== undefined ? "once" : (simple?.every ?? "rule"),
		date: date === "" ? tomorrow(timeZone, now) : date,
		time: timed?.time ?? time?.slice(0, 5) ?? "09:00",
		follows: zone === undefined || zone === COMPUTER,
		timeZone: zone === undefined || zone === COMPUTER ? timeZone : zone,
		days: simple?.every === "week" ? simple.days : ["MO"],
		count: simple !== undefined && "count" in simple ? String(simple.count) : "1",
		rule: times?.kind === "repeat" ? times.rule : "",
		auth: hook?.auth ?? "token",
		events: hook?.events.join(", ") ?? "",
		folder: file?.folder ?? "",
		pattern: file?.pattern ?? "",
		settle: String(file?.settleSeconds ?? 8),
		siblingFile: file?.sibling?.file ?? "",
		siblingField: file?.sibling?.field ?? "",
		siblingEquals: file?.sibling?.equals ?? "",
		prompt: settings.prompt,
		session: target.session,
		// Placed by the server before; a template has none.
		location: target.location as Location | null,
		model: target.model,
		tools: target.tools,
		title: target.title,
		perHour: String(limits.perHour),
		gap: String(limits.gapSeconds),
		eventChars: String(limits.eventChars),
		catchUp: String(limits.catchUpHours),
	};
}

/** Whether `draft`'s times follow this computer's time zone: a rule's own text says it. */
export function draftFollows({ repeat, rule, follows }: Draft): boolean {
	return repeat === "rule" && rule.trim() !== "" ? followsComputer(rule) : follows;
}

/** What changes in `draft` when its times are to follow this computer's time zone, or not. */
export function withFollows(draft: Draft, follows: boolean): Partial<Draft> {
	if (draft.repeat !== "rule") return { follows };
	return {
		follows,
		rule: follows ? followingRule(draft.rule) : zonedRule(draft.rule, draft.timeZone.trim() || "UTC"),
	};
}

/** The settings `draft` says, or what is wrong with it. `stored`: what it started from, its rule kept while unchanged. */
export function settingsOf(
	draft: Draft,
	{ description, stored, now }: { readonly description: string; readonly stored?: Source; readonly now: number },
):
	| { readonly kind: "ready"; readonly settings: SettingsInput }
	| { readonly kind: "wrong"; readonly errors: DraftErrors } {
	const errors: { -readonly [K in keyof Draft]?: "required" | "number" } = {};
	const number = (
		field: "count" | "settle" | "perHour" | "gap" | "eventChars" | "catchUp",
		min: number,
		max: number,
	) => {
		const value = Number(draft[field].trim());
		if (/^\d+$/.test(draft[field].trim()) && value >= min && value <= max) return value;
		errors[field] = "number";
		return min;
	};
	if (draft.prompt.trim() === "") errors.prompt = "required";
	const source = sourceOf(draft, stored, now, errors, number);
	const limits = {
		perHour: number("perHour", 1, 600),
		gapSeconds: number("gap", 0, 86_400),
		eventChars: number("eventChars", 200, 100_000),
		catchUpHours: number("catchUp", 0, 168),
	};
	if (Object.keys(errors).length > 0) return { kind: "wrong", errors };
	const { session, location, model, tools, title, prompt } = draft;
	return {
		kind: "ready",
		settings: {
			description,
			source,
			prompt,
			limits,
			target: { session, location, model, tools, title: title.trim() },
		},
	};
}

function sourceOf(
	draft: Draft,
	stored: Source | undefined,
	now: number,
	errors: { -readonly [K in keyof Draft]?: "required" | "number" },
	number: (field: "count" | "settle", min: number, max: number) => number,
): Source {
	switch (draft.kind) {
		case "schedule": {
			const times = timesOf(draft, stored, now, errors, number);
			return { kind: "schedule", times };
		}
		case "webhook": {
			const events = draft.events.split(",").map((event) => event.trim());
			return { kind: "webhook", auth: draft.auth, events: events.filter((event) => event !== "") };
		}
		case "file": {
			if (draft.folder.trim() === "") errors.folder = "required";
			if (draft.pattern.trim() === "") errors.pattern = "required";
			const sibling = {
				file: draft.siblingFile.trim(),
				field: draft.siblingField.trim(),
				equals: draft.siblingEquals.trim(),
			};
			const given = Object.values(sibling).filter((each) => each !== "").length;
			// All three or none.
			if (given === 1 || given === 2) {
				for (const [field, value] of Object.entries(sibling))
					if (value === "")
						errors[`sibling${field[0]!.toUpperCase()}${field.slice(1)}` as "siblingFile"] = "required";
			}
			return {
				kind: "file",
				folder: draft.folder.trim(),
				pattern: draft.pattern.trim(),
				settleSeconds: number("settle", 0, 600),
				...(given === 3 ? { sibling } : {}),
			};
		}
		case "composio":
			return stored?.kind === "composio" ? stored : { kind: "composio", trigger: "" };
	}
}

function timesOf(
	draft: Draft,
	stored: Source | undefined,
	now: number,
	errors: { -readonly [K in keyof Draft]?: "required" | "number" },
	number: (field: "count", min: number, max: number) => number,
): Extract<Source, { kind: "schedule" }>["times"] {
	const timeZone = draft.follows ? COMPUTER : draft.timeZone.trim();
	if (draft.repeat === "rule") {
		if (draft.rule.trim() === "") errors.rule = "required";
		return { kind: "repeat", rule: draft.rule.trim() };
	}
	if (draft.repeat === "minutes" || draft.repeat === "hours") {
		const count = number("count", 1, draft.repeat === "minutes" ? 10_080 : 720);
		return repeat({ every: draft.repeat, count }, stored, now);
	}
	if (!TIME.test(draft.time)) errors.time = "required";
	if (timeZone === "") errors.timeZone = "required";
	if (draft.repeat === "once") {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) errors.date = "required";
		return { kind: "once", at: `${draft.date}T${draft.time}`, timeZone };
	}
	if (draft.repeat === "week" && draft.days.length === 0) errors.days = "required";
	if (Object.keys(errors).some((field) => field === "time" || field === "timeZone" || field === "days"))
		return { kind: "repeat", rule: "" };
	const { time } = draft;
	if (draft.repeat === "week") {
		const days = WEEKDAYS.filter((day) => draft.days.includes(day));
		return repeat({ every: "week", days, time, timeZone }, stored, now);
	}
	return repeat({ every: draft.repeat, time, timeZone }, stored, now);
}

/** `simple` as its rule: the one stored while it says the same, so its start stays. */
function repeat(simple: SimpleRepeat, stored: Source | undefined, now: number) {
	const before = stored?.kind === "schedule" && stored.times.kind === "repeat" ? stored.times.rule : undefined;
	if (before !== undefined && JSON.stringify(simpleOf(before)) === JSON.stringify(simple))
		return { kind: "repeat" as const, rule: before };
	return { kind: "repeat" as const, rule: safeRule(simple, now) };
}

/** The rule of `simple`; one with a zone nobody knows still gives a rule, whose times say what is wrong. */
function safeRule(simple: SimpleRepeat, now: number): string {
	try {
		return ruleOf(simple, now);
	} catch {
		const zone = "timeZone" in simple ? simple.timeZone : "UTC";
		return `DTSTART;TZID=${zone}:20260101T000000\nRRULE:FREQ=DAILY`;
	}
}

/** Whether two forms say the same. */
export function sameDraft(one: Draft, other: Draft): boolean {
	return JSON.stringify(one) === JSON.stringify(other);
}

/** Tomorrow's date in `timeZone`, as a date field takes it. */
function tomorrow(timeZone: string, now: number): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(now + 86_400_000);
}
