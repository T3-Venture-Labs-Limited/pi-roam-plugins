// Looking something up in his documents: the word index gives candidates, Jev says how much each helps, and of those that
// say different things about one subject the newest comes first.

import type { Indexer, Passage, PassageDate } from "./indexer.ts";
import type { Jev, Question } from "./jev.ts";
import { masked } from "./masking.ts";

/** How many candidates Jev reads, how many are answered, and how good one must be: it answers a part at least. */
const READ = 40;
export const FOUND_MAX = 4;
export const GOOD = 2;
const SEARCH_MS = 10_000;
const DATE_MS = 6_000;

/** A passage as it is answered. */
export type Found = Passage &
	PassageDate & {
		/** Another passage found says something newer about the same thing. */
		readonly older: boolean;
	};

const COMMON = new Set(
	(
		"a about after all also an and any are as at be been before but by can could did do does for from get had has have he " +
		"her him his how i if in into is it its me more my new no not now of on or our out she should so some than that the " +
		"their them then there these they this to up use was we were what when where which who why will with would you your"
	).split(" "),
);

/** The words of a question worth looking for. */
export function wordsOf(question: string): string[] {
	const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	return [...new Set(words.filter((word) => word.length > 1 && !COMMON.has(word)))].slice(0, 24);
}

/** A passage as Jev reads it: masked before it is cut, as a cut could part a secret from the word that announces it. */
const asRead = (head: string, body: string): string => `${head}\n${masked(body).slice(0, 900)}`;

const STEPS = [
	"Not at all: another subject.",
	"Same subject, but it does not answer it.",
	"It answers a part of it.",
	"It holds exactly the fact or rule that is needed.",
];

/** The best passages for `question` in the folders `within`; none when nothing fits well. */
export async function lookUp(
	indexer: Indexer,
	jev: Jev,
	question: string,
	within: readonly string[],
	signal: AbortSignal,
): Promise<readonly Found[]> {
	const words = wordsOf(question);
	const candidates = await indexer.search(words, within, READ, SEARCH_MS);
	if (candidates.length === 0) return [];
	const names = candidates.map((_passage, index) => `p${index}`);
	const scores = await jev.ask(
		{
			looking_for: question,
			passages: Object.fromEntries(candidates.map(({ head, body }, index) => [names[index], asRead(head, body)])),
		},
		new Map(
			names.map((name): [string, Question] => [
				name,
				{ ask: `How much does passage ${name} help with what is looked for?`, steps: STEPS },
			]),
		),
		signal,
	);
	const best = candidates
		.map((passage, index) => ({ passage, score: scores.get(names[index]!) ?? 0 }))
		.filter(({ score }) => score >= GOOD)
		.sort((one, other) => other.score - one.score)
		.slice(0, FOUND_MAX)
		.map(({ passage }) => passage);
	if (best.length === 0) return [];
	const dates = await indexer.dates(best, words, DATE_MS);
	const dated = best.map((passage, index) => ({ ...passage, ...dates[index]!, older: false }));
	return dated.length === 1 ? dated : newestFirst(dated, await against(jev, dated, signal));
}

/** Which pairs of passages say different things about one subject, as `i-j`. */
async function against(jev: Jev, found: readonly Found[], signal: AbortSignal): Promise<ReadonlySet<string>> {
	const pairs = found.flatMap((_one, i) => found.slice(i + 1).map((_other, k): [number, number] => [i, i + 1 + k]));
	try {
		const answers = await jev.ask(
			{
				passages: Object.fromEntries(found.map(({ head, body }, index) => [`p${index}`, asRead(head, body)])),
			},
			new Map(
				pairs.map(([i, j]): [string, Question] => [
					`${i}-${j}`,
					{
						ask: `Do passages p${i} and p${j} contradict each other?`,
						yes: "Yes: about the same thing they state a different value, choice, status or rule, so both can't be true today.",
						no: "No: different subjects, or they fit together.",
					},
				]),
			),
			signal,
		);
		return new Set([...answers].filter(([, sure]) => sure >= 0.7).map(([pair]) => pair));
	} catch {
		// The passages are good without it: their dates still stand beside them.
		return new Set();
	}
}

/** The passages with those that a newer one contradicts marked, and put behind it; otherwise in the order they came. */
export function newestFirst(found: readonly Found[], pairs: ReadonlySet<string>): readonly Found[] {
	const older = new Set<number>();
	for (const pair of pairs) {
		const [i, j] = pair.split("-").map(Number) as [number, number];
		const [one, other] = [found[i]!, found[j]!];
		if (one.date === "" || other.date === "" || one.date === other.date) continue;
		const [old, newer, index] = one.date < other.date ? [one, other, i] : [other, one, j];
		// A file's time says only that the text isn't newer than that: it makes nothing else old.
		if (newer.known !== "file" || old.known === "file") older.add(index);
	}
	const marked = found.map((passage, index) => ({ ...passage, older: older.has(index) }));
	return [
		...marked.filter((each) => !each.older),
		...marked.filter((each) => each.older).sort((a, b) => (a.date < b.date ? 1 : -1)),
	];
}
