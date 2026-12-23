// Which remembered lines a message needs, beyond those every chat has. Jev reads all of them at once: in the study this
// found more than a search by meaning, and there is no index to keep.

import type { Jev, Question } from "./jev.ts";
import { masked } from "./masking.ts";
import type { Note } from "./notes.ts";

/** How long a message waits for it. */
export const PICK_MS = 2_000;
/** The most lines added for one message, and the most that stay in a chat. */
export const PICKED_MAX = 6;
export const KEPT_MAX = 30;
/**
 * How sure Jev must be that a line is needed. Measured on 80 of his messages with blind judges: from 0.5 on, lines helped
 * 15 answers and misled 1; from 0.7 on they helped 5.
 */
export const SURE = 0.5;

/** The most lines Jev reads: past them those of other projects are left out. */
const READ_MAX = 400;
/** How many lines go in one question to Jev; more go side by side. */
const AT_ONCE = 100;

/** What he wrote, and the end of the answer he wrote it to. */
export type Said = { readonly text: string; readonly before: string };

/** The longest line a chat is given: more is cut, the note has it whole. */
const LINE_MAX = 1_000;

/** A line as a chat has it: its text and the note it is from. */
export const shownAs = (line: string, note: Pick<Note, "title">): string =>
	`${line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)} …` : line} [${note.title.slice(0, 100)}]`;

/** Every line a chat could be given beyond what it is told anyway: its own project's first. */
export function candidates(notes: readonly Note[], project: Note | undefined): readonly string[] {
	const near: string[] = [];
	const far: string[] = [];
	for (const note of notes) {
		if (note.kind === "about") continue;
		const into = note === project || note.kind === "other" ? near : far;
		for (const line of note.lines) if (!(note === project && line.always)) into.push(shownAs(line.text, note));
	}
	return [...near, ...far].slice(0, READ_MAX);
}

/** Jev's number for each of `lines`, asked beside `state` with `question`, which gets the name a line has there. */
export async function scored(
	jev: Jev,
	state: Readonly<Record<string, string>>,
	lines: readonly string[],
	question: (name: string) => Question,
	signal: AbortSignal,
): Promise<number[]> {
	const groups: (readonly string[])[] = [];
	for (let at = 0; at < lines.length; at += AT_ONCE) groups.push(lines.slice(at, at + AT_ONCE));
	const answers = await Promise.all(
		groups.map(async (group) => {
			const names = group.map((_line, index) => `n${index}`);
			const numbers = await jev.ask(
				{ ...state, notes: Object.fromEntries(group.map((line, index) => [names[index], line])) },
				new Map(names.map((name): [string, Question] => [name, question(name)])),
				signal,
			);
			return names.map((name) => numbers.get(name) ?? 0);
		}),
	);
	return answers.flat();
}

/** How sure Jev is of each line of `from` that `said` needs it, the surest first. */
export async function weighed(
	jev: Jev,
	said: Said,
	from: readonly string[],
	signal: AbortSignal,
): Promise<readonly { readonly line: string; readonly sure: number }[]> {
	// Masked before it is cut: a cut could part a secret from the word that announces it.
	const state = {
		message: masked(said.text).slice(0, 3_000),
		end_of_previous_answer: masked(said.before).slice(-600),
	};
	const sure = await scored(jev, state, from, needed, signal);
	return from.map((line, at) => ({ line, sure: sure[at]! })).sort((one, other) => other.sure - one.sure);
}

/** The lines of `from` that `said` needs, the surest first. */
export async function pick(jev: Jev, said: Said, from: readonly string[], signal: AbortSignal): Promise<string[]> {
	return (await weighed(jev, said, from, signal))
		.filter(({ sure }) => sure >= SURE)
		.slice(0, PICKED_MAX)
		.map(({ line }) => line);
}

const needed = (name: string): Question => ({
	ask: `Is note ${name} needed or clearly useful to answer the message?`,
	yes: "Yes, it holds knowledge or a rule this answer needs.",
	no: "No.",
});

/** What a chat keeps: the lines it had that are still in the notes, then the new ones; the oldest go first when full. */
export function kept(had: readonly string[], from: readonly string[], picked: readonly string[]): string[] {
	const there = new Set(from);
	const stay = had.filter((line) => there.has(line));
	return [...stay, ...picked.filter((line) => !stay.includes(line))].slice(-KEPT_MAX);
}
