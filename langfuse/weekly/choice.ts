// Which runs the weekly run reads in full: the flagged ones, spread over the kinds of trouble, and some picked at random
// from those nobody flagged, which show what the checks miss. The same week always gives the same choice. Pure.

import { createHash } from "node:crypto";
import type { Trouble } from "../own.ts";

export const CHOSEN = 20;
/** At least so many of them are unflagged. */
export const RANDOM = 5;
/** How many he is asked to rate. */
export const TO_RATE = 10;

export type Candidate = {
	readonly trace: string;
	readonly troubles: readonly Trouble[];
	/** He said something of it already. */
	readonly rated: boolean;
};
export type Chosen<T> = { readonly run: T; readonly random: boolean; readonly rate: boolean };

const order = (trace: string, salt: string): string => createHash("sha256").update(`${salt}/${trace}`).digest("hex");

export function chosenOf<T extends Candidate>(runs: readonly T[], week: number): Chosen<T>[] {
	const mixed = (salt: string, all: readonly T[]) =>
		all
			.map((run) => ({ run, at: order(run.trace, `${salt}/${week}`) }))
			.sort((a, b) => (a.at < b.at ? -1 : 1))
			.map(({ run }) => run);
	const kinds = [
		...Map.groupBy(
			mixed(
				"flagged",
				runs.filter(({ troubles }) => troubles.length > 0),
			),
			// Its worst trouble: `troublesOf` puts that first.
			({ troubles }) => troubles[0]!,
		).values(),
	];
	const plain = mixed(
		"random",
		runs.filter(({ troubles }) => troubles.length === 0),
	);
	const room = CHOSEN - Math.min(RANDOM, plain.length);
	const flagged: T[] = [];
	// One of each kind in turn, so a common trouble doesn't push out a rare one.
	for (let i = 0; flagged.length < room && kinds.some((kind) => i < kind.length); i++)
		for (const kind of kinds) if (i < kind.length && flagged.length < room) flagged.push(kind[i]!);
	const random = plain.slice(0, CHOSEN - flagged.length);
	// Half of what he rates went wrong by the checks, half didn't: it shows both kinds of mistakes they make.
	const open = (all: readonly T[]) => all.filter(({ rated }) => !rated);
	const wrong = open(flagged);
	const good = open(random);
	const fromGood = Math.max(TO_RATE / 2, TO_RATE - wrong.length);
	const rate = new Set([...good.slice(0, fromGood), ...wrong.slice(0, TO_RATE - Math.min(good.length, fromGood))]);
	return [
		...flagged.map((run) => ({ run, random: false, rate: rate.has(run) })),
		...random.map((run) => ({ run, random: true, rate: rate.has(run) })),
	];
}
