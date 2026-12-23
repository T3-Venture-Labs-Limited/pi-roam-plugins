// Writing the notes. A change is a list of edits of single lines, so every other line stays the same to the letter, and
// taking a change back is the same edits the other way round. A file is replaced whole or not at all, and only while it
// still is what was read: Obsidian and agents write it too.

import { copyFile, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { bodyAt, type Item, scan } from "./notes.ts";

/** One line of a note: what stood there and what stands there now, without its dash. */
export type Edit = {
	/** The note, by its path under `Memory/`. */
	readonly file: string;
	/** The heading it stands under, as written (`## Details`). */
	readonly head: string;
	/** `null`: a new line. */
	readonly was: string | null;
	/** `null`: the line goes. */
	readonly now: string | null;
	/** Where a new line goes: below the first of these that is there, else first under its heading. Left out: last. */
	readonly above?: readonly string[];
	/** What stands before a line that comes back, when it isn't a plain dash. */
	readonly dash?: string;
};

/** What a write came to. `changed`: a line isn't there any more as it was. */
export type Written =
	| { readonly kind: "done"; readonly edits: readonly Edit[]; readonly texts: ReadonlyMap<string, string> }
	| { readonly kind: "changed" }
	| { readonly kind: "refused"; readonly why: string }
	| { readonly kind: "failed"; readonly why: string };

/** How long earlier versions stay, and how often a write starts again when the file changed under it. */
const KEEP_MS = 30 * 24 * 60 * 60_000;
const TRIES = 3;

/** How many lines above it are kept with a line that goes, to find its place again. */
const ABOVE_MAX = 40;

/** The heading of what was replaced; it comes with its first line and goes with its last. */
export const HISTORY = "## History";

/** Reads a file as it is, or not at all: a sign that can't be read would be lost on writing. */
const PLAIN = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** A line and how it ends: a file may mix both ends, and its last line may have none. */
type Row = { text: string; end: string };

const SEVERAL = "This line goes on over several lines. Change it in Obsidian.";

/**
 * `text` with `edits` made, and the edits with what takes them back. `undefined`: a line isn't there. Every other line stays
 * the same to the letter.
 */
export function edited(
	text: string,
	edits: readonly Edit[],
	today: string,
): { readonly text: string; readonly edits: readonly Edit[] } | { readonly why: string } | undefined {
	const rows = [...text.matchAll(/([^\n]*?)(\r?\n|$)/g)].map(([, line, end]): Row => ({ text: line!, end: end! }));
	// The match behind the last line end is no line.
	if (rows.length > 1 && rows.at(-1)!.text === "" && rows.at(-1)!.end === "") rows.pop();
	const usual = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = () => rows.map((row) => row.text);
	const insert = (at: number, line: string) => {
		const last = rows[at - 1];
		const open = at === rows.length && last !== undefined && last.end === "";
		if (open) last.end = usual;
		rows.splice(at, 0, { text: line, end: open ? "" : usual });
	};
	const made: Edit[] = [];
	for (const edit of edits) {
		const from = bodyAt(lines());
		const { items, heads } = scan(lines(), from);
		const under = items.filter(({ head }) => head === edit.head);
		if (edit.was !== null) {
			const found = under.find((item) => item.text === edit.was);
			if (found === undefined) return undefined;
			if (found.end > found.at + 1) return { why: SEVERAL };
			made.push({ ...edit, above: aboveOf(under, found), ...(found.dash === "- " ? {} : { dash: found.dash }) });
			const row = rows[found.at]!;
			if (edit.now !== null) row.text = found.dash + edit.now + row.text.slice(row.text.trimEnd().length);
			else {
				rows.splice(found.at, 1);
				if (row.end === "" && found.at === rows.length && rows.length > 0) rows.at(-1)!.end = "";
				if (edit.head === HISTORY) dropEmpty(rows, from);
			}
			continue;
		}
		if (edit.now === null) continue;
		made.push(edit);
		const line = (edit.dash ?? "- ") + edit.now;
		const heading = heads.find((head) => head.text === edit.head);
		const place =
			edit.above === undefined
				? under.at(-1)
				: edit.above.map((each) => under.findLast((item) => item.text === each)).find((item) => item !== undefined);
		if (place !== undefined) insert(place.end, line);
		else if (under[0] !== undefined) insert(under[0].at, line);
		else if (heading !== undefined) insert(heading.at + 1, line);
		else {
			// The note has no such heading yet: it comes at the end, after one blank line.
			while (rows.length > from && rows.at(-1)!.text.trim() === "") rows.pop();
			for (const next of edit.head === "" ? [line] : ["", edit.head, line]) insert(rows.length, next);
			rows.at(-1)!.end = usual;
		}
	}
	for (const row of rows.slice(1, bodyAt(lines()))) if (/^updated:/.test(row.text)) row.text = `updated: ${today}`;
	return { text: rows.map((row) => row.text + row.end).join(""), edits: made };
}

/** Takes an empty History out of `rows`, with the blank lines above it. */
function dropEmpty(rows: Row[], from: number): void {
	const lines = rows.map(({ text }) => text);
	const at = scan(lines, from).heads.find(({ text }) => text === HISTORY)?.at;
	if (at === undefined) return;
	const next = lines.findIndex((line, index) => index > at && line.trim() !== "");
	if (next >= 0 && !/^#{1,2} /.test(lines[next]!)) return;
	let start = at;
	while (start > from && lines[start - 1]!.trim() === "") start--;
	// Before another part one blank line stays.
	rows.splice(start, (next < 0 ? rows.length : next - 1) - start);
}

/** The items above `one` under the same heading, the closest first. */
export const aboveOf = (under: readonly Item[], one: Item): string[] =>
	under
		.slice(0, under.indexOf(one))
		.map(({ text }) => text)
		.toReversed()
		.slice(0, ABOVE_MAX);

/** The edits that take `edits` back. */
export const reversed = (edits: readonly Edit[]): Edit[] =>
	edits.toReversed().map((edit) => ({ ...edit, was: edit.now, now: edit.was }));

/** Writes notes in `dir()`, one change at a time; the earlier version of each goes to `versions` first. */
export class NoteWriter {
	readonly #dir: () => string;
	readonly #versions: string;
	#last: Promise<unknown> = Promise.resolve();

	constructor(dir: () => string, versions: string) {
		this.#dir = dir;
		this.#versions = versions;
	}

	/** Runs `change` when every write before it is through. */
	inTurn<T>(change: () => Promise<T>): Promise<T> {
		const run = this.#last.then(change, change);
		this.#last = run.catch(() => undefined);
		return run;
	}

	/**
	 * Makes `edits`, all or none. `refuse` sees each file's text before and after, and says why it may not be so
	 * (`""`: it may). Call it `inTurn`.
	 */
	async write(
		edits: readonly Edit[],
		{ today, refuse }: { readonly today: string; refuse(file: string, was: string, now: string): string },
	): Promise<Written> {
		const files = [...new Set(edits.map(({ file }) => file))];
		const written: { readonly file: string; readonly was: string; readonly now: string }[] = [];
		const made: Edit[] = [];
		for (const file of files) {
			const own = edits.filter((edit) => edit.file === file);
			const one = await this.#file(file, own, today, refuse);
			if (one.kind !== "done") {
				await this.#back(written);
				return one;
			}
			written.push({ file, was: one.was, now: one.now });
			made.push(...one.edits);
		}
		return { kind: "done", edits: made, texts: new Map(written.map(({ file, now }) => [file, now])) };
	}

	/** All or none: what was written goes back, unless somebody wrote there since. */
	async #back(
		written: readonly { readonly file: string; readonly was: string; readonly now: string }[],
	): Promise<void> {
		for (const { file, was, now } of written.toReversed()) {
			const path = await realpath(join(this.#dir(), file));
			await replace(path, was, now);
		}
	}

	async #file(
		file: string,
		edits: readonly Edit[],
		today: string,
		refuse: (file: string, was: string, now: string) => string,
	): Promise<
		| { readonly kind: "done"; readonly was: string; readonly now: string; readonly edits: readonly Edit[] }
		| Exclude<Written, { readonly kind: "done" }>
	> {
		try {
			// A link stays one: what it leads to is replaced.
			const path = await realpath(join(this.#dir(), file));
			for (let turn = 0; turn < TRIES; turn++) {
				const was = PLAIN.decode(await readFile(path));
				const next = edited(was, edits, today);
				if (next === undefined) return { kind: "changed" };
				if ("why" in next) return { kind: "failed", why: next.why };
				const why = refuse(file, was, next.text);
				if (why !== "") return { kind: "refused", why };
				await this.#keep(path, file);
				if (await replace(path, next.text, was)) return { kind: "done", was, now: next.text, edits: next.edits };
			}
			return { kind: "changed" };
		} catch (error) {
			const { code } = error as NodeJS.ErrnoException;
			if (code === "ERR_ENCODING_INVALID_ENCODED_DATA")
				return { kind: "failed", why: "The note has signs that aren't UTF-8 text. Save it again in Obsidian." };
			return { kind: "failed", why: code ?? "unknown" };
		}
	}

	/** Keeps the note as it is now, and lets go of what is older than 30 days. */
	async #keep(path: string, file: string): Promise<void> {
		await mkdir(this.#versions, { recursive: true, mode: 0o700 });
		const stamp = new Date().toISOString().replaceAll(":", "-");
		await copyFile(path, join(this.#versions, `${stamp} ${file.replaceAll("/", " - ")}`));
		for (const name of await readdir(this.#versions)) {
			const old = join(this.#versions, name);
			const at = Date.parse(name.slice(0, 24).replace(/T(\d\d)-(\d\d)-/, "T$1:$2:"));
			if (Date.now() - at > KEEP_MS) await rm(old, { force: true });
		}
	}
}

/** Puts `text` in the place of the file at `path`; with `was`, only while the file still says that. */
export async function replace(path: string, text: string, was?: string): Promise<boolean> {
	// Obsidian leaves names that begin with a dot alone.
	const beside = join(dirname(path), `.${basename(path)}.${process.pid}.new`);
	try {
		const mode = await stat(path).then(
			(found) => found.mode & 0o777,
			() => 0o600,
		);
		const file = await open(beside, "w", mode);
		try {
			await file.writeFile(text, "utf8");
			await file.sync();
		} finally {
			await file.close();
		}
		if (was !== undefined && (await readFile(path, "utf8")) !== was) return false;
		await rename(beside, path);
		return true;
	} finally {
		await rm(beside, { force: true });
	}
}
