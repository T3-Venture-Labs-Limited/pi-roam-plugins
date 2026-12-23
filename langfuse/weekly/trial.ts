// Langfuse's own evaluators, on trial: how often each question agreed with what he said of the same run. Pure.

import { type Counted, saidWrong } from "../numbers.ts";

/** The chance from which a question counts as saying "yes, this went wrong". */
const YES = 0.5;
/** Questions where yes is good news. */
const GOOD_NEWS = new Set(["trial_user_confirm_success"]);

export type TrialRow = {
	readonly question: string;
	/** Runs with both his word and an answer. */
	readonly runs: number;
	readonly agreed: number;
	/** Runs he called good that it flagged, of all he called good. */
	readonly falseAlarms: number;
	readonly good: number;
};

export function trialOf(
	scores: readonly { readonly trace: string; readonly name: string; readonly value: number }[],
	runs: readonly (Pick<Counted, "mark" | "thumb"> & { readonly trace: string })[],
): TrialRow[] {
	const said = new Map(
		runs.flatMap((run) => {
			const wrong = saidWrong(run);
			return wrong === undefined ? [] : [[run.trace, wrong] as const];
		}),
	);
	const known = scores.flatMap(({ trace, name, value }) => {
		const wrong = said.get(trace);
		return wrong === undefined ? [] : [{ name, wrong, flags: value >= YES !== GOOD_NEWS.has(name) }];
	});
	return [...Map.groupBy(known, ({ name }) => name)]
		.map(([question, all]) => ({
			question,
			runs: all.length,
			agreed: all.filter(({ wrong, flags }) => wrong === flags).length,
			falseAlarms: all.filter(({ wrong, flags }) => flags && !wrong).length,
			good: all.filter(({ wrong }) => !wrong).length,
		}))
		.sort((a, b) => (a.question < b.question ? -1 : 1));
}
