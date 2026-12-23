// What was changed in the notes, by him on the page or from outside (Obsidian, an agent), as edits that can be taken back.
// A change from outside is found by comparing a note with how it was last seen. Kept in the plugin's own data, as is how
// each note was last seen; deleting it loses no memory.

import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { bodyAt, isHistory, scan } from "./notes.ts";
import { aboveOf, type Edit, replace } from "./writing.ts";

/** One change. */
export type Change = {
	readonly id: string;
	readonly at: number;
	/** The note's name. */
	readonly note: string;
	/** `chat`: he told an agent to. `outside`: by neither, but in the file. */
	readonly by: "page" | "chat" | "outside";
	/** What it said before (`""`: nothing) and says now (`""`: nothing). */
	readonly before: string;
	readonly after: string;
	/** For many lines at once: how many, instead of their texts. */
	readonly lines: number;
	readonly edits: readonly Edit[];
};

type Kept = { readonly seen: Record<string, string>; readonly changes: readonly Change[] };

/** The most changes kept, and how many differences in one note count as one change. */
const KEEP = 300;
const MANY = 12;

export class Changes {
	readonly #path: string;
	#kept: Kept;

	constructor(path: string) {
		this.#path = path;
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		this.#kept = read(path);
	}

	/** The newest first. */
	get all(): readonly Change[] {
		return this.#kept.changes;
	}

	seen(file: string): string | undefined {
		return this.#kept.seen[file];
	}

	/** Adds `changes`, drops the one with id `without`, and notes how files are now. */
	async keep({
		changes = [],
		without,
		texts = new Map(),
	}: {
		readonly changes?: readonly Change[];
		readonly without?: string;
		readonly texts?: ReadonlyMap<string, string>;
	}): Promise<void> {
		this.#kept = {
			seen: { ...this.#kept.seen, ...Object.fromEntries(texts) },
			changes: [...changes, ...this.#kept.changes.filter(({ id }) => id !== without)].slice(0, KEEP),
		};
		await replace(this.#path, JSON.stringify(this.#kept));
	}
}

function read(path: string): Kept {
	try {
		const { seen, changes } = JSON.parse(readFileSync(path, "utf8")) as Kept;
		if (typeof seen === "object" && Array.isArray(changes)) return { seen, changes };
	} catch {
		// The first start, or not readable: nothing was seen yet.
	}
	return { seen: {}, changes: [] };
}

/** A new change of note `note`. */
export const changeOf = (
	note: string,
	by: Change["by"],
	edits: readonly Edit[],
	{ before, after, lines = 1 }: { readonly before: string; readonly after: string; readonly lines?: number },
): Change => ({ id: randomUUID(), at: Date.now(), note, by, lines, before, after, edits });

/**
 * What somebody else changed in `file`, whose text went from `was` to `now`. Its History doesn't count, and neither does the
 * part between the --- lines.
 */
export function outside(file: string, note: string, was: string, now: string): Change[] {
	const items = (text: string) => {
		const lines = text.replaceAll("\r\n", "\n").split("\n");
		return scan(lines, bodyAt(lines)).items.filter(({ part }) => !isHistory(part));
	};
	const old = items(was);
	const fresh = items(now);
	// A line that only moved, or is there twice as often as before, isn't news.
	const gone = old.filter(({ text }) => !fresh.some((each) => each.text === text));
	const come = fresh.filter(({ text }) => !old.some((each) => each.text === text));
	const edits: Edit[] = [];
	for (const head of new Set([...gone, ...come].map((each) => each.head))) {
		const left = gone.filter((each) => each.head === head);
		const right = come.filter((each) => each.head === head);
		const under = old.filter((each) => each.head === head);
		for (let at = 0; at < Math.max(left.length, right.length); at++) {
			const one = left[at];
			edits.push({
				file,
				head,
				was: one?.text ?? null,
				now: right[at]?.text ?? null,
				...(one === undefined ? {} : { above: aboveOf(under, one) }),
				...(one === undefined || one.dash === "- " ? {} : { dash: one.dash }),
			});
		}
	}
	if (edits.length > MANY) return [changeOf(note, "outside", edits, { before: "", after: "", lines: edits.length })];
	return edits.map((edit) => changeOf(note, "outside", [edit], { before: edit.was ?? "", after: edit.now ?? "" }));
}
