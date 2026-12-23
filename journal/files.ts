// The notes as files. A change reads the note again, writes the new one beside it and swaps the two in one step; if the
// note changed in between, it starts over. So a change he makes in Obsidian at the same moment is never lost, and a full
// disk or a stop leaves the old note whole.

import { randomUUID } from "node:crypto";
import { link, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { journalDir, templatePath } from "./env.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TRIES = 8;

const pathOf = (day: string): string => {
	if (!DAY.test(day)) throw new Error(`${day} is no day`);
	return join(journalDir(), `${day}.md`);
};

const isMissing = (error: unknown): boolean => (error as { code?: string }).code === "ENOENT";

/** The text of `bytes`; refused when it isn't UTF-8, since writing it back would spoil it. */
function textOf(bytes: Uint8Array): string {
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		throw new Error("This note isn't plain text in UTF-8, so the journal doesn't touch it.");
	}
}

async function readIf(path: string): Promise<string | undefined> {
	try {
		return textOf(await readFile(path));
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long a note must have been left alone, and how long an empty one is waited for. */
const QUIET_MS = 60;
const EMPTY_MS = 1_500;
const PAUSE_MS = 20;

/**
 * The note at `path` once nobody is in the middle of saving it. Obsidian empties a note and then writes it: one that
 * reads as empty is most likely that moment, and is taken for empty only when it stays so.
 */
async function readSettled(path: string): Promise<string | undefined> {
	const start = Date.now();
	for (;;) {
		const text = await readIf(path);
		if (text === undefined) return undefined;
		const waited = Date.now() - start;
		const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: 0 }));
		const quiet = Math.abs(Date.now() - mtimeMs) >= QUIET_MS;
		if (waited >= EMPTY_MS || (quiet && text !== "")) return text;
		await pause(PAUSE_MS);
	}
}

/** The daily template (`""`: there is none). */
export const readTemplate = async (): Promise<string> => (await readIf(templatePath())) ?? "";

/** The days with a note, the oldest first. */
export async function listDays(): Promise<string[]> {
	const names = await readdir(journalDir());
	return names
		.filter((name) => name.endsWith(".md") && DAY.test(name.slice(0, -3)))
		.map((name) => name.slice(0, -3))
		.sort();
}

/** The note of `day`; `undefined`: there is none. */
export const readDay = (day: string): Promise<string | undefined> => readIf(pathOf(day));

/** What tells one state of the note of `day` from another, without reading it (`""`: there is none). */
export async function markOf(day: string): Promise<string> {
	try {
		const { mtimeMs, size, ino } = await stat(pathOf(day));
		return `${ino} ${mtimeMs} ${size}`;
	} catch (error) {
		if (isMissing(error)) return "";
		throw error;
	}
}

const FIRST =
	"---\ntype: daily\ndate: {{date}}\nday: {{date:dddd}}\ntags:\n  - daily\n---\n\n# {{date}}\n\n## Journal\n";

/** A new note of `day` from the template, without the template's empty bullet under Journal. */
function newNote(day: string, template: string): string {
	const weekday = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
	return (template === "" ? FIRST : template)
		.replaceAll("{{date:dddd}}", weekday)
		.replaceAll("{{date}}", day)
		.replaceAll("{{title}}", day)
		.replace(/^(## Journal\r?\n(?:(?!## ).*\r?\n)*?)- *\r?\n(?:\r?\n)?/m, "$1");
}

/** One change of a note after the other. */
const queues = new Map<string, Promise<unknown>>();

/** Changes the note of `day` by `change`, making it first when it is missing; answers the note as it is then. */
export function changeDay(day: string, change: (text: string) => string): Promise<string> {
	const next = (queues.get(day) ?? Promise.resolve()).catch(() => undefined).then(() => changed(day, change));
	queues.set(day, next);
	void next
		.catch(() => undefined)
		.finally(() => {
			if (queues.get(day) === next) queues.delete(day);
		});
	return next;
}

async function changed(day: string, change: (text: string) => string): Promise<string> {
	// The file itself, where the note is a link.
	const path = await realpath(pathOf(day)).catch((error: unknown) => {
		if (isMissing(error)) return pathOf(day);
		throw error;
	});
	/** What a save that began before our swap wrote into the old file, and what we had put in its place. */
	let late: { readonly text: string; readonly over: string } | undefined;
	for (let tried = 1; ; tried++) {
		const before = await readSettled(path);
		// Written once more since: that is newer still.
		const from =
			late !== undefined && late.over === before ? late.text : (before ?? newNote(day, await readTemplate()));
		const after = change(from);
		if (after === before) return after;
		// Hidden, so Obsidian doesn't show it for that moment.
		const beside = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
		try {
			const file = await open(beside, "wx", before === undefined ? 0o644 : (await stat(path)).mode);
			try {
				await file.writeFile(after, "utf8");
				await file.sync();
			} finally {
				await file.close();
			}
			if (before === undefined) {
				// A new note never takes the place of one made in this moment.
				try {
					await link(beside, path);
					return after;
				} catch (error) {
					if ((error as { code?: string }).code !== "EEXIST") throw error;
				}
			} else {
				const swapped = await swap(beside, path, before);
				if (swapped === "done") return after;
				if (swapped !== "changed") late = { text: swapped.late, over: after };
			}
		} finally {
			await rm(beside, { force: true });
		}
		if (tried === TRIES) throw new Error("The note keeps changing. Try again in a moment.");
	}
}

/** How long the old file is watched after the swap for a save that had it open already. */
const AFTER_MS = [10, 40, 100];

/**
 * Puts `beside` in the place of `path` while that still reads `before`. `late`: a save that began before the swap went into
 * the old file, which nobody would ever see again; its words are to be taken up.
 */
async function swap(
	beside: string,
	path: string,
	before: string,
): Promise<"done" | "changed" | { readonly late: string }> {
	const old = await open(path, "r").catch((error: unknown) => {
		if (isMissing(error)) return undefined;
		throw error;
	});
	if (old === undefined) return "changed";
	const read = async () => {
		const { size } = await old.stat();
		const bytes = Buffer.alloc(size);
		const { bytesRead } = await old.read(bytes, 0, size, 0);
		return textOf(bytes.subarray(0, bytesRead));
	};
	try {
		if ((await read()) !== before) return "changed";
		await rename(beside, path);
		for (const ms of AFTER_MS) {
			await pause(ms);
			let now = await read();
			if (now === before) continue;
			// Emptied and not written yet, or written in pieces: its words are whole once they stay the same.
			for (let waited = 0; waited < EMPTY_MS; waited += QUIET_MS) {
				await pause(QUIET_MS);
				const next = await read();
				if (next === now && next !== "") break;
				now = next;
			}
			if (now !== before && now !== "") return { late: now };
		}
		return "done";
	} finally {
		await old.close();
	}
}
