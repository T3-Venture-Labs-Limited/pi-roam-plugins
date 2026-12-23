// What waits for his answer: `Memory/To settle.md`. One `##` heading for each question, two sides with their date, why it
// isn't clear, and his answer. He can answer there as well as on the page; an answered one never comes back.

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { type Line, type Note, scan } from "./notes.ts";
import { ORIGIN, withoutOrigin } from "./origin.ts";
import { type Edit, HISTORY } from "./writing.ts";

/** The file's name under `Memory/`. */
export const TO_SETTLE = "To settle.md";

/** One side of a question. */
export type Side = {
	readonly text: string;
	readonly date: string;
	readonly by: Line["by"];
	/** The document or chat it is from; `""`: not said. */
	readonly where: string;
};

/** Something that contradicts itself, or isn't clear. */
export type Question = {
	/** Another one as soon as anything of it changes. */
	readonly id: string;
	readonly title: string;
	readonly sides: readonly [Side, Side];
	readonly why: string;
	/** The note it is about, by its name; `""`: not said. */
	readonly note: string;
	/** How the line begins that an answer replaces; `""`: none does. */
	readonly line: string;
	/** Which side agents get now; `-1`: neither. */
	readonly use: -1 | 0 | 1;
	/** Its heading, as written, and its line for the answer. */
	readonly head: string;
	readonly answer: string;
};

const SIDE = /^(\d{4}-\d{2}-\d{2})(?: \((you|file)(?:, ([^)]+))?\))?: (.+)$/;
const ANSWER = /^\*\*Answer:\*\*\s*(.*)$/;

/** The questions in `text` that have no answer. */
export function questionsIn(text: string): Question[] {
	const { items } = scan(text.replaceAll("\r\n", "\n").split("\n"));
	const open: Question[] = [];
	for (const [at, head] of new Map(items.map((item) => [item.headAt, item.head]))) {
		const own = items.filter((item) => item.headAt === at).map((item) => item.text);
		// Two with the same heading: the second one's turn comes when the first has its answer.
		if (open.some((each) => each.head === head)) continue;
		const answer = own.find((item) => ANSWER.test(item));
		if (!head.startsWith("## ") || answer === undefined || ANSWER.exec(answer)![1] !== "") continue;
		const sides = own.flatMap((item): Side[] => {
			const found = SIDE.exec(item);
			if (found === null) return [];
			return [{ date: found[1]!, by: (found[2] ?? "") as Side["by"], where: found[3] ?? "", text: found[4]! }];
		});
		const [one, other] = sides;
		if (one === undefined || other === undefined) continue;
		const field = (name: string) =>
			own
				.find((item) => item.startsWith(`${name}: `))
				?.slice(name.length + 2)
				.trim() ?? "";
		const said = field("In use").toLowerCase();
		open.push({
			id: createHash("sha256")
				.update([head, ...own].join("\n"))
				.digest("base64url")
				.slice(0, 16),
			title: head.replace(/^## +(?:\d+\. *)?/, ""),
			sides: [one, other],
			why: field("Why it isn't clear"),
			note: field("Note"),
			line: field("Line"),
			use: said === "first" ? 0 : said === "second" ? 1 : said === "neither" ? -1 : stronger(one, other),
			head,
			answer,
		});
	}
	return open;
}

/** Whose side counts until he answers: his own word before a document, then the later one. */
function stronger(one: Side, other: Side): 0 | 1 {
	if (one.by !== other.by && one.by === "you") return 0;
	if (one.by !== other.by && other.by === "you") return 1;
	return other.date > one.date ? 1 : 0;
}

/** Reads the questions, and only when the file changed. No file: there are none. */
export class QuestionsReader {
	#stamp = "";
	#open: readonly Question[] = [];

	async read(dir: string): Promise<readonly Question[]> {
		try {
			const path = join(dir, TO_SETTLE);
			const { mtimeMs, size, ino } = await stat(path);
			const stamp = `${path} ${mtimeMs} ${size} ${ino}`;
			if (stamp !== this.#stamp) {
				this.#open = questionsIn(await readFile(path, "utf8"));
				this.#stamp = stamp;
			}
			return this.#open;
		} catch {
			this.#stamp = "";
			return [];
		}
	}
}

/** His answer: a side, both, or his own words. */
export type Answer = { readonly pick: "first" | "second" | "both" | "own"; readonly text: string };

/** What an answer does to the notes, and what the page says of it. */
export type Settled = { readonly edits: readonly Edit[]; readonly before: string; readonly after: string };

/** The edits that write `answer` to `question` into its note and behind "Answer:"; or why they can't be made. */
export function settled(
	question: Question,
	answer: Answer,
	notes: readonly Note[],
	today: string,
): Settled | { readonly why: string } {
	const { sides, use, head } = question;
	const mine = `(you, ${today})`;
	const at = answer.pick === "first" ? 0 : 1;
	const chosen = answer.pick === "own" ? answer.text : answer.pick === "both" ? "both are true" : sides[at].text;
	const note = notes.find(({ title }) => title.toLowerCase() === question.note.toLowerCase());
	const line = question.line === "" ? undefined : note?.lines.find(({ text }) => text.startsWith(question.line));
	const edits: Edit[] = [];
	let before = "";
	// What agents get already needs no line. Anything else must reach a note, or it would only look settled.
	const kept = (answer.pick === "first" || answer.pick === "second") && at === use;
	if (!kept && note === undefined)
		return {
			why:
				question.note === ""
					? `The question doesn't say which note it is about. Write "- Note: …" below it in ${TO_SETTLE}.`
					: `There is no note "${question.note}". Correct "Note:" in ${TO_SETTLE}.`,
		};
	if (!kept && question.line !== "" && line === undefined)
		return {
			why: `No line of ${note?.title} begins with "${question.line}" any more. Correct "Line:" in ${TO_SETTLE}.`,
		};
	if (note !== undefined) {
		const add = (text: string) => edits.push(added(note, `${text} ${mine}`));
		if (answer.pick === "both") {
			for (const [index, side] of sides.entries()) if (index !== use) add(side.text);
		} else if (kept) {
			if (line !== undefined) edits.push(replaced(note, line, `${withoutOrigin(line.text)} ${mine}`));
		} else if (line === undefined) add(chosen);
		else {
			before = line.text;
			const start = /^\*\*.+?\*\*\s*(?:\([^)]*\))?:\s*/.exec(line.text)?.[0] ?? "";
			edits.push(replaced(note, line, `${start}${chosen} ${mine}`), retired(note, line, today));
		}
	}
	edits.push({
		file: TO_SETTLE,
		head,
		was: question.answer,
		now: `**Answer:** ${chosen} ${mine}`,
	});
	return { edits, before, after: chosen };
}

/** Puts `now` in the place of `line`. */
export const replaced = (note: Note, line: Line, now: string): Edit => ({
	file: note.file,
	head: line.head,
	was: line.text,
	now,
});

/** A new line, last under `head`; without one, in the part of a project that isn't in every chat, or last of all. */
export function added(note: Note, text: string, head?: string): Edit {
	const usual = note.kind === "project" ? note.lines.findLast(({ always }) => !always) : note.lines.at(-1);
	return { file: note.file, head: head ?? usual?.head ?? "## Details", was: null, now: text };
}

/** The line that keeps `line` in the note's History, with both dates. */
export function retired(note: Note, line: Line, today: string): Edit {
	const from = ORIGIN.exec(line.text)?.[0] ?? "";
	const text = `Until ${today}: ${withoutOrigin(line.text)} ${from}`.trim();
	return { file: note.file, head: HISTORY, was: null, now: text };
}
