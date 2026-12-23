// "Remember this", said in a chat. A new line first meets what is remembered already: when it repeats, corrects or outdates a
// line, nothing is saved until the agent says which line it replaces, so two lines that contradict never stand side by side
// unseen. Whether he asked for it at all is decided before (`agent-server.ts`).

import type { Question } from "./jev.ts";
import { withoutOrigin } from "./origin.ts";
import type { NoteView, Outcome, Remembered } from "./own.ts";
import { shownAs } from "./picking.ts";

/**
 * How sure Jev must be that a new line touches an old one. Measured with 20 statements: the outdated line was
 * found for 12 of 13, and came first for 11; below this number lines were only about the same subject.
 */
export const TOUCHES = 0.45;
/** The most old lines shown to the agent. */
const SHOWN_MAX = 4;
/** Below this a line has nothing to do with the new one, so it doesn't say where that goes. */
const NEAR = 0.1;

/** What the agent asks for. */
export type Wish = {
	readonly text: string;
	/** The note's name; `""`: the one of the project at hand. */
	readonly note: string;
	/** For a project: every chat of it gets the line. */
	readonly always: boolean;
	/** The line it takes the place of, as the agent has it; `""`: none. */
	readonly replaces: string;
	/** The agent saw the lines it touches, and both hold. */
	readonly beside: boolean;
};

type Named = { readonly file: string; readonly head: string; readonly text: string };

/** What the desk does (`memory-desk.ts`), and Jev's word for each line. */
export type Hands = {
	readonly notes: readonly NoteView[];
	add(line: Named): Promise<Outcome>;
	change(line: Named & { readonly to: string }): Promise<Outcome>;
	confirm(line: Named): Promise<Outcome>;
	forget(line: Named): Promise<Outcome>;
	/** How sure it is that `text` touches each of `lines`; `undefined`: nobody can say now. */
	touching(text: string, lines: readonly string[]): Promise<readonly number[] | undefined>;
};

type Placed = { readonly note: NoteView; readonly line: NoteView["lines"][number] };

const refused = (why: string, lines: readonly string[] = []): Remembered => ({
	kind: "refused",
	why,
	lines: [...lines],
});

/** Saves `wish`, for a chat of project `project` (`""`: none). */
export async function remember(wish: Wish, project: string, hands: Hands): Promise<Remembered> {
	const { notes } = hands;
	const text = plain(wish.text, notes);
	if (text === "") return refused("There is nothing in it.");
	const all = placedIn(notes);
	const title = wish.note === "" ? project : wish.note;
	const note = notes.find((each) => each.title.toLowerCase() === title.trim().toLowerCase());

	if (wish.replaces !== "") {
		const old = await find(all, wish.replaces, wish.note, hands);
		if ("why" in old) return refused(old.why, old.lines);
		const { touched, unchecked } = await touchedBy(text, all, hands);
		const also = touched.filter((each) => each.line !== old.line).map(shown);
		return said(await hands.change({ ...named(old), to: text }), old.note, text, {
			replaced: old.line.text,
			also,
			unchecked,
		});
	}
	if (note === undefined)
		return refused(
			title === ""
				? "This chat has no project's note: say which note."
				: `There is no note "${title}". Take one of these.`,
			notes.map((each) => each.title),
		);
	// The same words again: he says it still holds.
	const same = all.find((each) => each.note === note && lower(each, notes) === text.toLowerCase());
	if (same !== undefined) return said(await hands.confirm(named(same)), note, text);

	const { ranked, touched, unchecked } = await touchedBy(text, all, hands);
	if (!wish.beside && touched.length > 0) return { kind: "touches", lines: touched.map(shown) };

	// Among its like: under the heading of the closest line that is in no chat by itself.
	const always = wish.always && note.kind === "project";
	const close = ranked.find((each) => each.note === note && !each.line.always && each.sure >= NEAR);
	const head = always ? "## Always" : note.kind === "about" ? "" : (close?.line.head ?? "");
	return said(await hands.add({ file: note.file, head, text }), note, text, { unchecked });
}

/** Takes a line out of its note. */
export async function forget(line: string, hands: Hands): Promise<Remembered> {
	const old = await find(placedIn(hands.notes), line, "", hands);
	if ("why" in old) return refused(old.why, old.lines);
	const outcome = await hands.forget(named(old));
	return outcome.kind === "done"
		? { kind: "forgotten", note: old.note.title, line: withoutOrigin(old.line.text) }
		: said(outcome, old.note, "");
}

const placedIn = (notes: readonly NoteView[]): Placed[] =>
	notes.flatMap((note) => note.lines.map((line): Placed => ({ note, line })));

const named = ({ note, line }: Placed): Named => ({ file: note.file, head: line.head, text: line.text });
/** A line as agents have it everywhere: with the note's name behind it. */
const shown = ({ note, line }: Placed): string => shownAs(line.text, { title: note.title });

/** Every line by how much `text` touches it, and those it does. */
async function touchedBy(text: string, all: readonly Placed[], hands: Hands, from = TOUCHES) {
	const sure = await hands.touching(text, all.map(shown));
	const ranked = all
		.map((placed, at) => ({ ...placed, sure: sure?.[at] ?? 0 }))
		.sort((one, other) => other.sure - one.sure);
	return {
		ranked,
		touched: ranked.filter((each) => each.sure >= from).slice(0, SHOWN_MAX),
		unchecked: sure === undefined,
	};
}

/** The note's name an agent may have behind a line, `… [Bakery]`: only one there is, else it is part of the line. */
function noteBehind(text: string, notes: readonly NoteView[]): { readonly text: string; readonly title: string } {
	const found = /^(.*\S)\s+\[([^\]]+)\]$/s.exec(text.trim());
	const title = notes.find((note) => note.title.slice(0, 100) === found?.[2])?.title ?? "";
	return title === "" ? { text, title } : { text: found![1]!, title };
}

/** A line's words alone: without the dash, the note's name behind it, and who said it. */
const plain = (text: string, notes: readonly NoteView[]): string =>
	withoutOrigin(
		noteBehind(text, notes)
			.text.replace(/\s+/g, " ")
			.trim()
			.replace(/^[-*](?: +|$)/, ""),
	);

const lower = ({ line }: Placed, notes: readonly NoteView[]): string => plain(line.text, notes).toLowerCase();

/**
 * The line `wanted` says word for word, in note `title` when more notes have it. Anything less is no permission to touch a
 * line: then the ones that may be meant.
 */
async function find(
	all: readonly Placed[],
	wanted: string,
	title: string,
	hands: Hands,
): Promise<Placed | { readonly why: string; readonly lines: readonly string[] }> {
	const { notes } = hands;
	const text = plain(wanted, notes).toLowerCase();
	const whole = all.filter((each) => lower(each, notes) === text);
	const where = (noteBehind(wanted, notes).title || title).toLowerCase();
	const there =
		whole.length > 1 && where !== "" ? whole.filter(({ note }) => note.title.toLowerCase() === where) : whole;
	if (new Set(there.map(({ note }) => note)).size === 1) return there[0]!;
	if (whole.length > 1)
		return { why: "More than one note says that. Give the line with its note, as here.", lines: whole.map(shown) };
	const like = text === "" ? [] : all.filter((each) => lower(each, notes).startsWith(text));
	const meant = like.length > 0 ? like : text === "" ? [] : (await touchedBy(wanted, all, hands, NEAR)).touched;
	return {
		why:
			"No remembered line says exactly that, so nothing changed." +
			(meant.length > 0 ? " If the owner means one of these, call again with the whole line." : ""),
		lines: meant.slice(0, SHOWN_MAX).map(shown),
	};
}

/** What came of a write, in words for the agent. */
function said(
	outcome: Outcome,
	note: NoteView,
	line: string,
	{
		replaced = "",
		also = [],
		unchecked = false,
	}: { readonly replaced?: string; readonly also?: readonly string[]; readonly unchecked?: boolean } = {},
): Remembered {
	switch (outcome.kind) {
		case "done":
			return {
				kind: "saved",
				note: note.title,
				line,
				replaced: withoutOrigin(replaced),
				also: [...also],
				unchecked,
			};
		case "full":
			return refused(
				`${note.title} is full, so nothing was saved. Propose to the owner which of these lines to replace or forget.`,
				note.lines.filter(({ always }) => always).map(({ text }) => text),
			);
		case "secret":
			return refused("That holds a password or key, so nothing was saved. Such things belong in Secrets.");
		case "changed":
			return refused("The note changed at this moment, so nothing was saved. Try once more.");
		default:
			return refused(`Nothing was saved: ${outcome.why}`);
	}
}

/** What Jev is asked of one old line, `name`. */
export const touches = (name: string): Question => ({
	ask:
		`Is note ${name} about the very same fact or rule as the new statement, so that the new statement repeats it, ` +
		"corrects it or makes it outdated?",
	yes: "Yes: keeping both would repeat or contradict.",
	no: "No: both can stand side by side.",
});
