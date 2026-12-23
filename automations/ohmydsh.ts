// ohmydsh's own files of schedules and triggers, read: what each entry would be here. Only read, never written, and
// only what an automation needs of them. Whoever imports decides where they live and makes them (`import.ts`).

import { open, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createZstdDecompress } from "node:zlib";
import { FIRST_LIMITS, type Limits, PROMPT_MAX, type Source, WEBHOOK_AUTHS } from "./contract.ts";
import { followingRule, ruleOf, type SimpleRepeat, WEEKDAYS } from "./engine/schedule-form.ts";

/** A model as DSH names it. */
export type DshModel = { readonly provider: string; readonly model: string; readonly effort: string | undefined };

/** One entry of ohmydsh, as an automation: what an import still has to find (the folder, the model) beside it. */
export type Entry =
	| {
			readonly kind: "entry";
			/** Which entry it is (`schedule:<id>`, `trigger:<id>`): importing again finds the same automation. */
			readonly key: string;
			readonly name: string;
			readonly description: string;
			readonly source: Source;
			readonly prompt: string;
			readonly limits: Limits;
			readonly session: "new" | "one";
			readonly title: string;
			readonly tools: "all" | "read";
			readonly folder: string | undefined;
			readonly model: DshModel | undefined;
			/** The chat it woke there (`""`: none). */
			readonly chat: string;
			readonly notes: readonly string[];
	  }
	| { readonly kind: "left-out"; readonly name: string; readonly why: string };

/**
 * Every schedule and trigger of the ohmydsh whose data is in `folder`; `undefined`: none is there. `follow`: its times
 * of day follow this computer's time zone, in place of the one ohmydsh keeps with each.
 */
export async function readOhmydsh(folder: string, now: number, follow: boolean): Promise<Entry[] | undefined> {
	const schedules = await json(join(folder, "storages", "schedule.json"));
	const triggers = await json(join(folder, "triggers", "automations.json"));
	if (schedules === undefined && triggers === undefined) return undefined;
	const entries: Entry[] = [];
	const tasks = record(record(record(schedules).tables).tasks);
	for (const [id, task] of Object.entries(tasks))
		entries.push(await scheduleEntry(id, record(task), folder, now, follow));
	for (const trigger of array(record(triggers).automations)) entries.push(triggerEntry(record(trigger)));
	return entries.map((entry) => {
		if (entry.kind !== "entry" || entry.chat === "") return entry;
		const shared = entries.filter((each) => each.kind === "entry" && each !== entry && each.chat === entry.chat);
		if (shared.length === 0) return entry;
		const names = shared.map((each) => `"${each.name}"`).join(", ");
		const note = `In ohmydsh it shared its chat with ${names}. To share one here too, move them into the same session.`;
		return { ...entry, notes: [...entry.notes, note] };
	});
}

type Json = Readonly<Record<string, unknown>>;

const record = (value: unknown): Json =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
const array = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The JSON in `file`; `undefined` when there is no such file. */
async function json(file: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(file, "utf8")) as unknown;
	} catch (error) {
		if ((error as { code?: string }).code === "ENOENT") return undefined;
		throw error;
	}
}

async function scheduleEntry(id: string, task: Json, folder: string, now: number, follow: boolean): Promise<Entry> {
	const saved = record(task.record);
	const name = text(saved.title).slice(0, 200) || "Schedule";
	const kept = timesOf(saved, now);
	if (typeof kept === "string") return { kind: "left-out", name, why: kept };
	const zone = kept.kind === "repeat" ? /^\s*DTSTART;TZID=([^:;]+):/.exec(kept.rule)?.[1] : undefined;
	// A moment ("in 20 minutes") and an interval name no time of day: they stay what they are.
	const times =
		follow && kept.kind === "repeat" && zone !== undefined ? { ...kept, rule: followingRule(kept.rule) } : kept;
	const prompt = text(saved.prompt);
	if (prompt === "" || prompt.length > PROMPT_MAX) return { kind: "left-out", name, why: "its prompt can't be kept" };
	const target = record(task.target);
	const create = record(target.create);
	const session = text(target.sessionId);
	const cwd = text(create.cwd) || (session === "" ? undefined : await sessionFolder(folder, session));
	const notes: string[] = [];
	if (times !== kept)
		notes.push(`In ohmydsh its time was kept in ${zone}; here it follows this computer's time zone.`);
	if (text(task.status) !== "active") notes.push(`It was ${text(task.status) || "not active"} in ohmydsh.`);
	if (session !== "")
		notes.push("It woke one chat in ohmydsh; here it wakes a session of its own, made at its first run.");
	return {
		kind: "entry",
		key: `schedule:${id}`,
		name,
		description: "",
		source: { kind: "schedule", times },
		prompt,
		limits: FIRST_LIMITS,
		session: target.kind === "new" ? "new" : "one",
		title: "",
		tools: "all",
		folder: cwd,
		model: undefined,
		chat: session,
		notes,
	};
}

/** A stored schedule's times, or why they can't be kept. */
function timesOf(saved: Json, now: number): Extract<Source, { kind: "schedule" }>["times"] | string {
	const at = text(saved.scheduledAt);
	const timeZone = text(saved.timeZone);
	const time = text(saved.time).slice(0, 5);
	const simple = (repeat: SimpleRepeat) => ({ kind: "repeat" as const, rule: ruleOf(repeat, now) });
	switch (saved.kind) {
		case "rrule":
			return { kind: "repeat", rule: text(saved.rrule) };
		case "at":
		case "after":
			// Stored as an instant: the same one, written in UTC.
			return { kind: "once", at: at.slice(0, 16), timeZone: "UTC" };
		case "every": {
			const minutes = Number(saved.everySeconds) / 60;
			if (!Number.isInteger(minutes) || minutes < 1) return "it repeats by seconds; the shortest here is a minute";
			return simple({ every: "minutes", count: minutes });
		}
		case "daily":
			return simple({ every: "day", time, timeZone });
		case "weekly":
			return simple({
				every: "week",
				days: array(saved.weekdays).flatMap((day) => WEEKDAYS[Number(day) - 1] ?? []),
				time,
				timeZone,
			});
		default:
			return `its timing ("${text(saved.kind)}") has no counterpart here`;
	}
}

function triggerEntry(saved: Json): Entry {
	const name = text(saved.name).slice(0, 200) || "Trigger";
	const from = record(saved.source);
	const notes: string[] = [];
	const source = sourceOf(from, record(saved.target), notes);
	if (source === undefined) return { kind: "left-out", name, why: `its source ("${text(from.kind)}") is unknown` };
	const prompt = text(saved.prompt);
	if (prompt === "" || prompt.length > PROMPT_MAX) return { kind: "left-out", name, why: "its prompt can't be kept" };
	const target = record(saved.target);
	const limits = record(saved.limits);
	const model = record(target.model);
	const tools = target.tools === "standard" ? "all" : "read";
	if (tools === "all" && target.sandbox === "read-only")
		notes.push("ohmydsh ran it in a read-only folder; here it may change files.");
	const [actions, toolkits] = [target.allowTools, target.allowToolkits].map((list) =>
		array(list)
			.map(text)
			.filter((each) => each !== ""),
	) as [string[], string[]];
	if (actions.length > 0)
		notes.push(`ohmydsh let it take these Composio actions without asking, Pi doesn't: ${actions.join(", ")}.`);
	if (toolkits.length > 0)
		notes.push(`ohmydsh let it read with these Composio toolkits, Pi doesn't: ${toolkits.join(", ")}.`);
	return {
		kind: "entry",
		key: `trigger:${text(saved.id)}`,
		name,
		description: text(saved.description).slice(0, 2_000),
		source,
		prompt,
		limits: {
			perHour: within(limits.maxPerHour, 1, 600, FIRST_LIMITS.perHour),
			gapSeconds: within(limits.minIntervalSec, 0, 86_400, FIRST_LIMITS.gapSeconds),
			eventChars: within(saved.maxEventChars, 200, 100_000, FIRST_LIMITS.eventChars),
			catchUpHours: FIRST_LIMITS.catchUpHours,
		},
		session: target.mode === "reuse" ? "one" : "new",
		title: text(target.title).slice(0, 200),
		tools,
		folder: text(target.cwd) || undefined,
		chat: text(target.sessionId),
		model:
			text(model.model) === ""
				? undefined
				: {
						provider: text(model.provider),
						model: text(model.model),
						effort: text(model.reasoningEffort) || undefined,
					},
		notes,
	};
}

function sourceOf(from: Json, target: Json, notes: string[]): Source | undefined {
	switch (from.kind) {
		case "webhook": {
			notes.push("Its secret stays in ohmydsh: make a new one here and give it to the sender with the new address.");
			const auth = WEBHOOK_AUTHS.find((each) => each === from.auth) ?? "token";
			return {
				kind: "webhook",
				auth,
				events: array(from.events)
					.map(text)
					.filter((event) => event !== ""),
			};
		}
		case "file": {
			const sibling = record(from.requireSibling);
			return {
				kind: "file",
				folder: text(from.path),
				pattern: text(from.pattern),
				settleSeconds: within(Number(from.settleMs) / 1000, 0, 600, 8),
				...(text(sibling.file) === ""
					? {}
					: { sibling: { file: text(sibling.file), field: text(sibling.field), equals: text(sibling.equals) } }),
			};
		}
		case "composio":
			notes.push("Composio events can't start runs here yet: it can't be switched on until its source is changed.");
			return { kind: "composio", trigger: text(from.triggerSlug), detail: composioDetail(from, target, notes) };
		default:
			return undefined;
	}
}

/** `value` as a whole number from `min` to `max`, `fallback` for none. */
function within(value: unknown, min: number, max: number, fallback: number): number {
	const number = Number(value);
	return value === undefined || !Number.isFinite(number) ? fallback : Math.min(Math.max(Math.round(number), min), max);
}

/** The folder chat `session` of ohmydsh worked in: its header's, the first line of its log; none when it can't be read. */
async function sessionFolder(folder: string, session: string): Promise<string | undefined> {
	const root = join(folder, "sessions");
	try {
		for (const place of await readdir(root)) {
			const files = await readdir(join(root, place, session)).catch(() => []);
			const log = files.find((file) => file.endsWith(".jsonl.zstd"));
			if (log === undefined) continue;
			return cwdIn(await firstLine(join(root, place, session, log)));
		}
	} catch {
		// Another layout or none: the automation takes its place's folder.
	}
	return undefined;
}

/** The first line of the compressed log `file`, of at most 1 MiB; the rest is not read. */
async function firstLine(file: string): Promise<string> {
	const handle = await open(file, "r");
	const unpack = handle.createReadStream({ end: 1024 * 1024 }).pipe(createZstdDecompress());
	let line = "";
	try {
		for await (const chunk of unpack) {
			line += (chunk as Buffer).toString("utf8");
			const end = line.indexOf("\n");
			if (end !== -1) return line.slice(0, end);
			if (line.length > 1024 * 1024) break;
		}
	} finally {
		unpack.destroy();
		await handle.close();
	}
	return line;
}

/** The working folder a chat's header line names, wherever in it. */
function cwdIn(line: string): string | undefined {
	const find = (value: unknown): string | undefined => {
		const { cwd } = record(value);
		if (typeof cwd === "string" && cwd.startsWith("/")) return cwd;
		for (const each of Object.values(record(value))) {
			const found = typeof each === "object" ? find(each) : undefined;
			if (found !== undefined) return found;
		}
		return undefined;
	};
	return find(JSON.parse(line) as unknown);
}

/** The most of a Composio trigger that is kept (`Source`'s `detail`). */
const DETAIL_MAX = 4_000;

/**
 * What a Composio trigger is made of, whole, as JSON, for the day its events can start runs here: its source with the
 * trigger's filter (`triggerConfig`), and what its runs were allowed. Without those two when they are too long to keep.
 */
function composioDetail(from: Json, { allowTools, allowToolkits }: Json, notes: string[]): string {
	const whole = JSON.stringify({ ...from, allowTools, allowToolkits });
	if (whole.length <= DETAIL_MAX) return whole;
	notes.push("Its Composio filter and allowed tools are too long to keep here: look them up in ohmydsh.");
	const { triggerSlug, triggerInstanceId, connectedAccountId } = from;
	return JSON.stringify({ triggerSlug, triggerInstanceId, connectedAccountId }).slice(0, DETAIL_MAX);
}
