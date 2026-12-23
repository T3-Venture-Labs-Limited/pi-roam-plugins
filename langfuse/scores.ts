// What a run gets in Langfuse beside its record: the facts counted, how he took it, and what he said of it. Every score has
// one id and one date for good, so a new value takes the old one's place.

import { createHash } from "node:crypto";
import { MODEL, WORDING } from "./jev.ts";
import { isExpensive, isSlow, type Usual } from "./numbers.ts";
import { REASONS } from "./own.ts";
import type { Score } from "./queue.ts";
import type { StoredRun } from "./store.ts";

const scoreOf = (
	run: Pick<StoredRun, "trace" | "endedAt">,
	name: string,
	type: Score["type"],
	value: Score["value"],
	more: Pick<Score, "comment" | "metadata"> = {},
): Score => ({
	id: createHash("sha256").update(`${run.trace}/${name}`).digest("hex").slice(0, 32),
	trace: run.trace,
	name,
	type,
	value,
	at: run.endedAt,
	...more,
});

/** The facts that something went wrong: one that didn't happen has no score; with `again` it takes back an earlier one. */
export function factScores(run: StoredRun, usual: Usual, again = false): Score[] {
	const fact = (name: string, happened: boolean, comment = "") =>
		happened
			? [scoreOf(run, `fact_${name}`, "BOOLEAN", 1, comment === "" ? {} : { comment })]
			: again
				? [scoreOf(run, `fact_${name}`, "BOOLEAN", null)]
				: [];
	return [
		...fact("failed", run.ending === "failed"),
		...fact("stuck", run.stuck !== "", run.stuck),
		...fact("unchecked", run.unchecked),
		...fact("expensive", isExpensive(run, usual)),
		...fact("slow", isSlow(run, usual)),
	];
}

/** Whether he corrected an answer that said it was done; a new cut-off can take it back. */
export const doneScore = (run: StoredRun, corrected: boolean): Score =>
	scoreOf(run, "fact_done_corrected", "BOOLEAN", corrected ? 1 : null);

const judge = { metadata: { model: MODEL, wording: WORDING } } as const;

export const replyScores = (run: StoredRun): Score[] => [
	scoreOf(run, "reply_corrected", "NUMERIC", run.corrected, judge),
	scoreOf(run, "reply_unclear", "NUMERIC", run.unclear, judge),
	...(run.kind === "" ? [] : [scoreOf(run, "reply_kind", "CATEGORICAL", run.kind, judge)]),
];

const WORDS: Readonly<Record<(typeof REASONS)[number], string>> = {
	wrong: "wrong or doesn't work",
	misunderstood: "misunderstood me",
	rule: "ignored a rule",
	"not-done": "said done but wasn't",
	"too-much": "did too much",
	needless: "asked needlessly",
	unclear: "unclear",
	slow: "too slow or expensive",
};

/** His thumb, with his reasons as its comment; none takes it back. */
export function thumbScore(run: StoredRun): Score {
	const { thumb, reasons, note } = run.rating;
	const comment = [
		REASONS.filter((each) => reasons.includes(each))
			.map((each) => WORDS[each])
			.join(", "),
		note,
	]
		.filter(Boolean)
		.join(": ");
	return scoreOf(
		run,
		"owner_thumb",
		"CATEGORICAL",
		thumb === "none" ? null : thumb,
		comment === "" ? {} : { comment },
	);
}

export const markScore = (run: StoredRun): Score =>
	scoreOf(
		run,
		"owner_mark",
		"CATEGORICAL",
		run.mark === "" ? null : run.mark === "right" ? "right first time" : "not right",
	);

/** What the weekly run found, in Claude's words. */
export const findingScore = (run: StoredRun, kind: string, verdict: string, comment: string): Score =>
	scoreOf(run, `week_${kind}`, "CATEGORICAL", verdict, { comment });
