// What his notes show, counted from the notes alone: the last 30 days, his promises, and at most three patterns. A pattern
// says how often things went together, with its numbers, and never why.

import type { Note } from "./note.ts";
import type { Board, Pattern, Promised } from "./own.ts";
import { dayAfter } from "./when.ts";

/** How many days the Board shows. */
const DAYS = 30;
const PROMISES_MAX = 8;
/** The written days a pattern needs, and on each side of a pair. */
const LEAST = 14;
const SIDE = 5;
/** How far apart the two shares of a pair are at least. */
const APART = 0.25;
/** A habit ticked this seldom is worth a thought. */
const RARE = 0.1;
const PATTERNS_MAX = 3;

/** A note and its day. */
export type DayNote = { readonly day: string; readonly note: Note };

const promisedOf = ({ day, note }: DayNote): Promised => ({
	day,
	text: note.promise,
	kept: note.kept,
	block: note.block,
});

/** Every promise of `notes`, the newest first. */
export const promisesOf = (notes: readonly DayNote[]): Promised[] =>
	notes
		.filter(({ note }) => note.promise !== "")
		.map(promisedOf)
		.toSorted((a, b) => (a.day < b.day ? 1 : -1));

const doneIn = (note: Note, habit: string): boolean => note.habits.some(({ name, done }) => done && name === habit);

/** The two habits that go together most, of the written `notes`. */
function pairOf(notes: readonly DayNote[], habits: readonly string[]): Pattern | undefined {
	let best: { readonly pattern: Pattern; readonly apart: number } | undefined;
	// In the order he keeps them, the day's own: the earlier one first.
	for (const [at, a] of habits.entries())
		for (const b of habits.slice(at + 1)) {
			const withA = notes.filter(({ note }) => doneIn(note, a));
			const without = notes.filter(({ note }) => !doneIn(note, a));
			if (withA.length < SIDE || without.length < SIDE) continue;
			const both = withA.filter(({ note }) => doneIn(note, b)).length;
			const other = without.filter(({ note }) => doneIn(note, b)).length;
			const apart = both / withA.length - other / without.length;
			if (apart < APART || apart <= (best?.apart ?? 0)) continue;
			best = {
				pattern: { kind: "pair", a, b, both, withA: withA.length, other, without: without.length },
				apart,
			};
		}
	return best?.pattern;
}

/** What `notes` show of `habits` and promises. */
export function patternsOf(notes: readonly DayNote[], habits: readonly string[]): Pattern[] {
	const written = notes.filter(({ note }) => note.written);
	if (written.length < LEAST) return [];
	const found: (Pattern | undefined)[] = [];
	const said = promisesOf(written).filter(({ kept }) => kept !== "");
	if (said.length >= SIDE) {
		const count = (kept: string) => said.filter((each) => each.kept === kept).length;
		found.push({ kind: "promises", yes: count("yes"), partly: count("partly"), no: count("no") });
		const blocks = said.map(({ block }) => block).filter((block) => block !== "");
		const [most] = [...new Set(blocks)]
			.map((block) => ({ block, times: blocks.filter((each) => each === block).length }))
			.toSorted((a, b) => b.times - a.times);
		if (most !== undefined && most.times >= 3) found.push({ kind: "block", ...most, of: blocks.length });
	}
	found.push(pairOf(written, habits));
	const [rare] = habits
		.map((habit) => ({ habit, done: written.filter(({ note }) => doneIn(note, habit)).length }))
		.filter(({ done }) => done / written.length <= RARE)
		.toSorted((a, b) => a.done - b.done);
	if (rare !== undefined) found.push({ kind: "rare", ...rare, of: written.length });
	return found.filter((each) => each !== undefined).slice(0, PATTERNS_MAX);
}

/** The Board on `today`, of `notes` (any order) and the habits he keeps now. */
export function boardOf(notes: readonly DayNote[], habits: readonly string[], today: string): Board {
	const byDay = new Map(notes.map((each) => [each.day, each.note]));
	return {
		habits: [...habits],
		days: Array.from({ length: DAYS }, (_, at) => {
			const day = dayAfter(today, at - DAYS + 1);
			const note = byDay.get(day);
			return {
				day,
				written: note?.written ?? false,
				done: habits.map((habit) => note !== undefined && doneIn(note, habit)),
			};
		}),
		promises: promisesOf(notes).slice(0, PROMISES_MAX),
		patterns: patternsOf(notes, habits),
		counted: notes.filter(({ note }) => note.written).length,
	};
}
