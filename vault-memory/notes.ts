// The notes as they are in the vault: Markdown files under `Memory/`, one memory a line, each line ending with where it
// comes from and when, `(you, 2026-12-14)` or `(file, 2026-12-10)`. The files are the memory: they are read again
// whenever one changed. Only `writing.ts` writes them.

import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { ORIGIN } from "./origin.ts";

/** How long `About me` and an "Always" part may get, in characters. */
export const ABOUT_MAX = 3_000;
export const ALWAYS_MAX = 2_500;

/** The largest file and the most files read: past them something that isn't a note stands there. */
const FILE_MAX = 300_000;
const FILES_MAX = 200;
/** How long an empty file may still be one that is being written. */
const EMPTY_MS = 5_000;

/** One remembered line. */
export type Line = {
	/** As it stands in the note, without its dash. */
	readonly text: string;
	/** `you`: he said it. `file`: from a document. `""`: the line doesn't say. */
	readonly by: "you" | "file" | "";
	/** When it was said, `YYYY-MM-DD`; `""` when the line doesn't say. */
	readonly date: string;
	/** Whether every chat of the note's project has it. */
	readonly always: boolean;
	/** The heading it stands under, as written (`### Oven`); `""`: none. */
	readonly head: string;
};

/** One note. */
export type Note = {
	/** Its path under `Memory/`. */
	readonly file: string;
	readonly title: string;
	readonly kind: "about" | "project" | "other";
	/** The folders whose chats get it, as written (`~/projects/bakery`). */
	readonly folders: readonly string[];
	/** Folders that count as retired: never searched. */
	readonly retired: readonly string[];
	/** What every chat it belongs to gets: the whole text of `About me`, a project's "Always" part. */
	readonly told: string;
	readonly lines: readonly Line[];
	/** How many characters `told` is over its limit; 0: it fits. */
	readonly over: number;
	/** What is wrong with the file, in plain words. */
	readonly problem: string;
};

/** The note in `text`; `undefined`: a file that isn't one (its frontmatter says another type). */
export function parseNote(file: string, text: string): Note | undefined {
	const { fields, body, problem } = frontmatter(text.replaceAll("\r\n", "\n"));
	const type = one(fields.type);
	if (type !== "" && type !== "memory") return undefined;
	const title = basename(file, ".md");
	const kind = file === "About me.md" ? "about" : file.startsWith("Projects/") ? "project" : "other";
	const parts = sections(body);
	const always = parts.get("always") ?? "";
	const told = (kind === "about" ? withoutHistory(body) : kind === "project" ? always : "").trim();
	const limit = kind === "about" ? ABOUT_MAX : ALWAYS_MAX;
	const lines: Line[] = [];
	for (const { text: line, head, part } of scan(body.split("\n")).items) {
		if (isHistory(part)) continue;
		const origin = ORIGIN.exec(line);
		lines.push({
			text: line,
			by: (origin?.[1] ?? "") as Line["by"],
			date: origin?.[2] ?? "",
			always: kind === "about" || (kind === "project" && part.toLowerCase() === "always"),
			head,
		});
	}
	return {
		file,
		title,
		kind,
		folders: many(fields.folders),
		retired: many(fields.retired),
		told,
		lines,
		over: Math.max(0, told.length - limit),
		problem,
	};
}

/** One line with a dash. */
export type Item = {
	/** Which of the lines it is, and the first one behind everything that belongs to it. */
	readonly at: number;
	readonly end: number;
	readonly text: string;
	/** What stands before the text: spaces and the dash. */
	readonly dash: string;
	/** The heading it is under, and which of the lines that is (-1: none). */
	readonly head: string;
	readonly headAt: number;
	/** The name of the `##` part that heading is in, without its signs. */
	readonly part: string;
};

export const isHistory = (part: string): boolean => part.toLowerCase() === "history";

const ITEM = /^(\s*[-*] +)(.+)$/;
const HEADING = /^(#{2,6}) +(.+?)\s*$/;
const depth = (line: string): number => line.length - line.trimStart().length;

/** Where a note's own text begins: behind the part between the --- lines. */
export function bodyAt(lines: readonly string[]): number {
	if (lines[0] !== "---") return 0;
	const end = lines.findIndex((line, at) => at > 0 && /^---\s*$/.test(line));
	return end < 0 ? 0 : end + 1;
}

/** The headings and items of `lines` from `from` on; what is between fences is neither. */
export function scan(
	lines: readonly string[],
	from = 0,
): { readonly items: readonly Item[]; readonly heads: readonly { readonly at: number; readonly text: string }[] } {
	const items: Item[] = [];
	const heads: { at: number; text: string }[] = [];
	let part = "";
	let fenced = false;
	for (let at = from; at < lines.length; at++) {
		const line = lines[at]!;
		if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
		if (fenced) continue;
		const heading = HEADING.exec(line);
		if (heading !== null) {
			heads.push({ at, text: line.trim() });
			if (heading[1] === "##") part = heading[2]!;
			continue;
		}
		const item = ITEM.exec(line);
		if (item === null) continue;
		const { at: headAt, text: head } = heads.at(-1) ?? { at: -1, text: "" };
		items.push({ at, end: endOf(lines, at), text: item[2]!.trim(), dash: item[1]!, head, headAt, part });
	}
	return { items, heads };
}

/** The first line behind the item at `at`: it goes on in the lines right below that begin no other, and in deeper ones. */
function endOf(lines: readonly string[], at: number): number {
	const own = depth(lines[at]!);
	let end = at + 1;
	for (let next = end; next < lines.length; next++) {
		const line = lines[next]!;
		// A blank line ends it, unless something deeper follows.
		if (line.trim() === "") continue;
		const deeper = depth(line) > own;
		if (!deeper && (next > end || ITEM.test(line) || /^(?:#{1,6} |\s*(?:```|~~~))/.test(line))) break;
		end = next + 1;
	}
	return end;
}

/** The body's parts by the name of their `##` heading, in small letters; what stands before the first one is `""`. */
function sections(body: string): Map<string, string> {
	const parts = new Map<string, string>();
	let name = "";
	let fenced = false;
	for (const line of body.split("\n")) {
		if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
		const heading = fenced ? null : /^## +(.+?)\s*$/.exec(line);
		if (heading !== null) name = heading[1]!.toLowerCase();
		else parts.set(name, `${parts.get(name) ?? ""}${line}\n`);
	}
	return parts;
}

/** The text without its History: what was replaced is for him, not for the chats. */
const withoutHistory = (body: string): string => body.replace(/^## +history\s*$[\s\S]*?(?=^## |(?![\s\S]))/gim, "");

type Fields = Readonly<Record<string, readonly string[]>>;

/** A file's frontmatter: names with one value or a list. It is his text, so what doesn't fit that is said, not thrown. */
function frontmatter(text: string): { readonly fields: Fields; readonly body: string; readonly problem: string } {
	if (!text.startsWith("---\n")) return { fields: {}, body: text, problem: "" };
	const end = text.indexOf("\n---", 3);
	if (end < 0) return { fields: {}, body: text, problem: "The part between the --- lines has no end." };
	const fields: Record<string, string[]> = {};
	let name = "";
	let problem = "";
	for (const line of text.slice(4, end + 1).split("\n")) {
		if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
		const item = /^\s*- +(.+)$/.exec(line);
		const field = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
		if (item !== null && name !== "") fields[name]!.push(plain(item[1]!));
		else if (field !== null) {
			name = field[1]!;
			const value = field[2]!.trim();
			const list = /^\[(.*)\]$/.exec(value);
			if (list !== null)
				fields[name] = list[1]!
					.split(",")
					.map(plain)
					.filter((each) => each !== "");
			else fields[name] = value === "" ? [] : [plain(value)];
		} else problem = `This line at the top of the note can't be read: ${line.trim().slice(0, 80)}`;
	}
	const after = text.indexOf("\n", end + 1);
	return { fields, body: after < 0 ? "" : text.slice(after + 1), problem };
}

const plain = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/, "$2");
const one = (values: readonly string[] | undefined): string => values?.[0] ?? "";
const many = (values: readonly string[] | undefined): readonly string[] => values ?? [];

/** The notes as last read. */
export type Notes = {
	readonly notes: readonly Note[];
	/** Why they can't be read, in plain words; `""`: they can. */
	readonly problem: string;
};

/** Reads the notes in a folder, and only what changed since the last time. */
export class NotesReader {
	readonly #known = new Map<string, { readonly stamp: string; readonly note: Note | undefined }>();

	async read(dir: string): Promise<Notes> {
		let files: string[];
		try {
			files = (await readdir(dir, { recursive: true, withFileTypes: true }))
				.filter((entry) => entry.isFile() && entry.name.endsWith(".md") && !entry.name.startsWith("."))
				.map((entry) => join(entry.parentPath, entry.name))
				.sort()
				.slice(0, FILES_MAX);
		} catch (error) {
			const gone = (error as NodeJS.ErrnoException).code === "ENOENT";
			return { notes: [], problem: gone ? `There is no folder ${dir}.` : `${dir} can't be read.` };
		}
		const notes: Note[] = [];
		for (const path of files) {
			const file = relative(dir, path);
			try {
				const { mtimeMs, size, ino } = await stat(path);
				if (size > FILE_MAX) continue;
				const stamp = `${mtimeMs} ${size} ${ino}`;
				let known = this.#known.get(path);
				// Obsidian empties a note before it writes it: until then it is as it was.
				if (size === 0 && known?.note !== undefined && Date.now() - mtimeMs < EMPTY_MS) {
					notes.push(known.note);
					continue;
				}
				if (known?.stamp !== stamp) {
					known = { stamp, note: parseNote(file, await readFile(path, "utf8")) };
					this.#known.set(path, known);
				}
				if (known.note !== undefined) notes.push(known.note);
			} catch {
				// Gone or being replaced by Obsidian at this moment: as it was, or left out until the next message.
				const last = this.#known.get(path)?.note;
				if (last !== undefined) notes.push(last);
			}
		}
		for (const path of this.#known.keys()) if (!files.includes(path)) this.#known.delete(path);
		return { notes, problem: notes.length === 0 ? `There are no notes in ${dir}.` : "" };
	}
}
