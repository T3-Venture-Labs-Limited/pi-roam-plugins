// The memory as its owner works with it: the notes, what waits for his answer, and every change with its way back. One for
// the Pi; it checks no caller.

import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { Changes, changeOf, outside } from "./changes.ts";
import { notesDir, quietMs } from "./env.ts";
import { masked } from "./masking.ts";
import { ABOUT_MAX, ALWAYS_MAX, type Line, type Note, NotesReader, parseNote } from "./notes.ts";
import { withoutOrigin } from "./origin.ts";
import type { ChangeView, NoteView, Outcome, QuestionView } from "./own.ts";
import { type Answer, added, QuestionsReader, replaced, retired, settled, TO_SETTLE } from "./questions.ts";
import { type Edit, NoteWriter, reversed } from "./writing.ts";

/** What the page shows. */
export type Shown = {
	readonly notes: readonly NoteView[];
	readonly questions: readonly QuestionView[];
	readonly changes: readonly ChangeView[];
	readonly problem: string;
};

/** A line by where it stands and what it says. */
export type Named = { readonly file: string; readonly head: string; readonly text: string };

/** Where he asked for a change: on the page, or in a chat. */
export type By = "page" | "chat";

/** Edits, and what the page says of them. */
type Made = { readonly edits: readonly Edit[]; readonly before: string; readonly after: string };

const outcome = (kind: Outcome["kind"], why = "", change = ""): Outcome => ({ kind, why, change });

/** The day by the laptop's clock. */
export const today = (): string => new Date().toLocaleDateString("sv");

export class MemoryDesk {
	readonly #reader = new NotesReader();
	readonly #questions = new QuestionsReader();
	readonly #writer: NoteWriter;
	readonly #changes: Changes;
	readonly #show: (shown: Shown) => void;
	/** Each note whose changes from outside were looked at, as it was then. */
	readonly #looked = new Map<string, Note>();

	/** `dir`: where the plugin keeps its own data. `show` hears what there is after every look. */
	constructor(dir: string, show: (shown: Shown) => void) {
		this.#writer = new NoteWriter(notesDir, join(dir, "versions"));
		this.#changes = new Changes(join(dir, "changes.json"));
		this.#show = show;
	}

	/** Reads what there is now, and notes what somebody else changed. */
	refresh(): Promise<void> {
		return this.#writer.inTurn(() => this.#refresh());
	}

	async #refresh(): Promise<void> {
		const { notes, problem } = await this.#reader.read(notesDir());
		for (const note of notes) await this.#outside(note);
		this.#show({
			notes: notes.map(viewOf),
			questions: (await this.#questions.read(notesDir())).map(
				({ id, title, sides, why, note, line, use }): QuestionView => ({
					id,
					title,
					sides: sides.map((side) => ({ ...side })),
					why,
					note,
					line,
					use,
				}),
			),
			changes: this.#changes.all.map(({ edits: _edits, ...change }) => change),
			problem,
		});
	}

	/** Looks at a note that changed, once it was left alone for a minute: Obsidian saves while he types. */
	async #outside(note: Note): Promise<void> {
		if (this.#looked.get(note.file) === note) return;
		try {
			const path = join(notesDir(), note.file);
			const seen = this.#changes.seen(note.file);
			// How a note is when it is first seen, is what later changes are measured by.
			if (seen !== undefined && (await stat(path)).mtimeMs > Date.now() - quietMs()) return;
			const text = await readFile(path, "utf8");
			if (seen !== text)
				await this.#changes.keep({
					changes: seen === undefined ? [] : outside(note.file, note.title, seen, text),
					texts: new Map([[note.file, text]]),
				});
			this.#looked.set(note.file, note);
		} catch {
			// Being replaced at this moment: at the next look.
		}
	}

	change(line: Named, to: string, by: By = "page"): Promise<Outcome> {
		return this.#on(line, by, (note, found) => {
			const text = clean(to);
			if (text === "") return outcome("failed", "There is nothing in it.");
			if (secret(text, found.text)) return outcome("secret");
			return {
				edits: [replaced(note, found, mine(text)), retired(note, found, today())],
				before: found.text,
				after: text,
			};
		});
	}

	confirm(line: Named, by: By = "page"): Promise<Outcome> {
		return this.#on(line, by, (note, found) => {
			const text = withoutOrigin(found.text);
			return { edits: [replaced(note, found, mine(text))], before: found.text, after: mine(text) };
		});
	}

	forget(line: Named, by: By = "page"): Promise<Outcome> {
		return this.#on(line, by, (note, found) => ({
			edits: [{ file: note.file, head: found.head, was: found.text, now: null }],
			before: found.text,
			after: "",
		}));
	}

	add({ file, head, text }: Named, by: By = "page"): Promise<Outcome> {
		return this.#writer.inTurn(async () => {
			const { notes } = await this.#reader.read(notesDir());
			const note = notes.find((each) => each.file === file);
			if (note === undefined) return outcome("changed");
			const line = clean(text);
			if (line === "") return outcome("failed", "There is nothing in it.");
			if (secret(line, "")) return outcome("secret");
			// The part every chat gets is made when the note has none yet.
			const where = viewOf(note).heads.includes(head) || head === "## Always" ? head : undefined;
			return this.#make(note.title, by, { edits: [added(note, mine(line), where)], before: "", after: line });
		});
	}

	settle(id: string, answer: Answer): Promise<Outcome> {
		return this.#writer.inTurn(async () => {
			const question = (await this.#questions.read(notesDir())).find((each) => each.id === id);
			if (question === undefined) return outcome("changed");
			const text = clean(answer.text);
			if (answer.pick === "own" && text === "") return outcome("failed", "There is nothing in it.");
			if (answer.pick === "own" && secret(text, "")) return outcome("secret");
			const { notes, problem } = await this.#reader.read(notesDir());
			if (problem !== "") return outcome("failed", problem);
			const made = settled(question, { ...answer, text }, notes, today());
			if ("why" in made) return outcome("failed", made.why);
			return this.#make(question.note || basename(TO_SETTLE, ".md"), "page", made);
		});
	}

	undo(id: string): Promise<Outcome> {
		return this.#writer.inTurn(async () => {
			const change = this.#changes.all.find((each) => each.id === id);
			if (change === undefined) return outcome("changed");
			// What was there may come back, also to a note that is full by now.
			return this.#write(reversed(change.edits), () => "", { without: id });
		});
	}

	/** Does something to a line that is still there. */
	#on({ file, head, text }: Named, by: By, what: (note: Note, line: Line) => Outcome | Made): Promise<Outcome> {
		return this.#writer.inTurn(async () => {
			const { notes } = await this.#reader.read(notesDir());
			const note = notes.find((each) => each.file === file);
			const line = note?.lines.find((each) => each.text === text && each.head === head);
			if (note === undefined || line === undefined) return outcome("changed");
			const made = what(note, line);
			return "kind" in made ? made : this.#make(note.title, by, made);
		});
	}

	#make(note: string, by: By, { edits, before, after }: Made): Promise<Outcome> {
		return this.#write(edits, tooLong, { note, by, before, after });
	}

	async #write(
		edits: readonly Edit[],
		refuse: (file: string, was: string, now: string) => string,
		said: { readonly without: string } | ({ readonly note: string; readonly by: By } & Omit<Made, "edits">),
	): Promise<Outcome> {
		const found = new Map<string, string>();
		const written = await this.#writer.write(edits, {
			today: today(),
			refuse: (file, was, now) => {
				found.set(file, was);
				return refuse(file, was, now);
			},
		});
		switch (written.kind) {
			case "changed":
				await this.#refresh();
				return outcome("changed");
			case "refused":
				return outcome("full", written.why);
			case "failed":
				return outcome("failed", written.why);
			default: {
				// What somebody else had changed just before stands on its own.
				const others = [...found].flatMap(([file, was]) => {
					const seen = this.#changes.seen(file);
					return seen === undefined || seen === was || file === TO_SETTLE
						? []
						: outside(file, basename(file, ".md"), seen, was);
				});
				const change = "without" in said ? undefined : changeOf(said.note, said.by, written.edits, said);
				await this.#changes.keep({
					changes: [...(change === undefined ? [] : [change]), ...others],
					texts: new Map([...written.texts].filter(([file]) => file !== TO_SETTLE)),
					...("without" in said ? { without: said.without } : {}),
				});
				await this.#refresh();
				return outcome("done", "", change?.id ?? "");
			}
		}
	}
}

/** What he typed, as one line without a dash or an end that says who. */
const clean = (text: string): string =>
	withoutOrigin(
		text
			.replace(/\s+/g, " ")
			.trim()
			.replace(/^[-*](?: +|$)/, ""),
	);

const mine = (text: string): string => `${text} (you, ${today()})`;

const removed = (text: string): number => masked(text).split("[removed]").length;

/** Whether `text` has a password or key that `was` hadn't. */
const secret = (text: string, was: string): boolean => removed(text) > removed(was);

/** Why a note may not go from `was` to `now`: it would be longer than chats should get, and longer than it is. */
function tooLong(file: string, was: string, now: string): string {
	const after = parseNote(file, now);
	if (after === undefined || after.over === 0) return "";
	return after.told.length > (parseNote(file, was)?.told.length ?? 0) ? after.title : "";
}

/** A note as the page has it. */
function viewOf(note: Note): NoteView {
	const { file, title, kind, folders, told, problem, lines } = note;
	return {
		file,
		title,
		kind,
		folders: [...folders],
		used: told.length,
		limit: kind === "about" ? ABOUT_MAX : kind === "project" ? ALWAYS_MAX : 0,
		problem,
		heads: [...new Set(lines.map(({ head }) => head))],
		lines: lines.map((line) => ({ ...line })),
	};
}
