/// <reference lib="esnext.temporal" />
// The arithmetic of the page and the report: weeks, shares, what is more than chance, and where Jev's chance becomes a
// verdict. Pure.

import type { RunNumbers, Share, Trouble, Week } from "./own.ts";

type Part = RunNumbers["models"][number];

/** A run as the arithmetic needs it. */
export type Counted = Omit<RunNumbers, "who" | "first" | "last"> & {
	readonly project: string;
	/** When he wrote after its answer (0: he didn't, or later than three days). */
	readonly replyAt: number;
	/** Jev's chances that his message corrects the answer, and shows he didn't understand it; -1: not asked yet. */
	readonly corrected: number;
	readonly unclear: number;
	/** What he said of it himself. */
	readonly mark: "" | "right" | "wrong";
	readonly thumb: "up" | "down" | "none";
};

const DAY = 24 * 60 * 60 * 1000;
/** A message later than this says nothing of the answer before it. */
export const REPLY_WITHIN = 3 * DAY;

/** The Monday, 00:00 in `zone`, of the week `back` weeks before the one `now` is in, and of the week after it. */
export function weekOf(now: number, zone: string, back: number): { readonly from: number; readonly to: number } {
	const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate();
	const monday = today.subtract({ days: today.dayOfWeek - 1 + 7 * back });
	const at = (date: Temporal.PlainDate) => date.toZonedDateTime(zone).epochMilliseconds;
	return { from: at(monday), to: at(monday.add({ days: 7 })) };
}

/** The starts of the seven days of the week that begins at `from`: one of them is an hour longer or shorter when the clocks change. */
export function daysOf(from: number, zone: string): number[] {
	const monday = Temporal.Instant.fromEpochMilliseconds(from).toZonedDateTimeISO(zone).toPlainDate();
	return Array.from({ length: 7 }, (_, i) => monday.add({ days: i }).toZonedDateTime(zone).epochMilliseconds);
}

/** Wilson's 95% interval of a share. */
export function interval({ yes, of }: Share): readonly [number, number] {
	if (of === 0) return [0, 1];
	const z = 1.959964;
	const p = yes / of;
	const mid = (p + (z * z) / (2 * of)) / (1 + (z * z) / of);
	const half = (z / (1 + (z * z) / of)) * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of));
	return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** Newcombe's 95% interval of how much larger `a` is than `b`. */
export function difference(a: Share, b: Share): readonly [number, number] {
	if (a.of === 0 || b.of === 0) return [-1, 1];
	const [p, q] = [a.yes / a.of, b.yes / b.of];
	const [[la, ua], [lb, ub]] = [interval(a), interval(b)];
	return [p - q - Math.hypot(p - la, ub - q), p - q + Math.hypot(ua - p, q - lb)];
}

/** The fewest answers a week needs before it is compared. */
export const WEEK_MIN = 30;

/** Whether a share is better or worse than before by more than chance. */
export function changeOf(now: Share, before: Share): "better" | "worse" | "none" {
	if (now.of < WEEK_MIN || before.of < WEEK_MIN) return "none";
	const [low, high] = difference(now, before);
	return low > 0 ? "better" : high < 0 ? "worse" : "none";
}

/** Jev's word on a run, as one chance: that he had to correct it or ask again. */
export const chanceOf = ({ corrected, unclear }: Pick<Counted, "corrected" | "unclear">): number =>
	Math.max(corrected, unclear);

/** What he said himself: a mark, else a thumb. */
export const saidWrong = ({ mark, thumb }: Pick<Counted, "mark" | "thumb">): boolean | undefined =>
	mark !== "" ? mark === "wrong" : thumb === "none" ? undefined : thumb === "down";

/** No cut-off can be told: right first time isn't shown. */
export const NO_CUTOFF = 2;
/** What Jev has to reach: 7 of 10 it flags are right; under half it says nothing. */
const GOOD = 0.7;
const USELESS = 0.5;
const FLAGGED_MIN = 5;

export type Cutoff = {
	readonly cutoff: number;
	/** Of the marked runs it flags, how many he had to correct. */
	readonly flagged: Share;
	/** Of those he had to correct, how many it flags. */
	readonly found: Share;
	readonly marks: number;
};

/** The cut-off his marks give: the lowest one at which enough of what it flags is right. */
export function cutoffOf(runs: readonly Pick<Counted, "corrected" | "unclear" | "mark" | "thumb">[]): Cutoff {
	const marked = runs.flatMap((run) => {
		const wrong = saidWrong(run);
		const chance = chanceOf(run);
		return wrong === undefined || chance < 0 ? [] : [{ wrong, chance }];
	});
	const at = (cutoff: number): Cutoff => {
		const flagged = marked.filter(({ chance }) => chance >= cutoff);
		const right = flagged.filter(({ wrong }) => wrong).length;
		return {
			cutoff,
			flagged: { yes: right, of: flagged.length },
			found: { yes: right, of: marked.filter(({ wrong }) => wrong).length },
			marks: marked.length,
		};
	};
	const tries = [...new Set(marked.map(({ chance }) => chance))].sort((a, b) => a - b).map(at);
	const share = ({ flagged }: Cutoff) => flagged.yes / flagged.of;
	const able = tries.filter(({ flagged }) => flagged.of >= FLAGGED_MIN);
	const good = able.find((one) => share(one) >= GOOD);
	if (good !== undefined) return good;
	const best = able.toSorted((a, b) => share(b) - share(a))[0];
	return best !== undefined && share(best) >= USELESS
		? best
		: { ...at(NO_CUTOFF), flagged: best?.flagged ?? { yes: 0, of: 0 } };
}

/** Whether he had to correct the answer or ask again; `undefined`: nobody can say. */
export function wentWrong(run: Counted, cutoff: number): boolean | undefined {
	if (run.by !== "person" || run.answerAt === 0 || run.replyAt === 0) return undefined;
	const said = saidWrong(run);
	if (said !== undefined) return said;
	const chance = chanceOf(run);
	return chance < 0 || cutoff === NO_CUTOFF ? undefined : chance >= cutoff;
}

export function quantile(values: readonly number[], q: number): number | null {
	if (values.length === 0) return null;
	const sorted = values.toSorted((a, b) => a - b);
	const at = (sorted.length - 1) * q;
	const low = Math.floor(at);
	return sorted[low]! + (sorted[Math.ceil(at)]! - sorted[low]!) * (at - low);
}

const sum = <T>(all: readonly T[], of: (each: T) => number): number => all.reduce((total, each) => total + of(each), 0);
const speedOf = (parts: readonly Part[]): number => {
	const ms = sum(parts, ({ timedMs }) => timedMs);
	return ms === 0 ? 0 : sum(parts, ({ timedTokens }) => timedTokens) / (ms / 1000);
};
const tokensOf = ({ input, cached, kept, output }: Part): number => input + cached + kept + output;
export const costOf = ({ cost, upkeep }: Pick<Counted, "cost" | "upkeep">): number => cost + upkeep;

/** The numbers of a week's runs. */
export function weekFrom(runs: readonly Counted[], from: number, cutoff: number): Week {
	const judged = runs.flatMap((run) => {
		const wrong = wentWrong(run, cutoff);
		return wrong === undefined ? [] : [{ run, wrong }];
	});
	const done = judged.filter(({ run }) => run.saysDone);
	const own = runs.filter(({ by }) => by === "person");
	const waits = own.flatMap(({ waitMs }) => (waitMs === null ? [] : [waitMs]));
	const parts = runs.flatMap(({ models }) => models);
	const group = <T>(all: readonly T[], key: (each: T) => string) => [...Map.groupBy(all, key)];
	return {
		from: from as Week["from"],
		right: { yes: judged.filter(({ wrong }) => !wrong).length, of: judged.length },
		silent: runs.filter(({ by, answerAt, replyAt }) => by === "person" && answerAt > 0 && replyAt === 0).length,
		undone: { yes: done.filter(({ wrong }) => wrong).length, of: done.length },
		trouble: { yes: runs.filter(({ ending, stuck }) => ending === "failed" || stuck !== "").length, of: runs.length },
		unchecked: runs.filter(({ unchecked }) => unchecked).length,
		runs: runs.length,
		waitMs: quantile(waits, 0.5),
		slowWaitMs: quantile(waits, 0.9),
		speed: speedOf(parts),
		cost: sum(runs, costOf),
		usualCost: quantile(own.map(costOf), 0.5) ?? 0,
		tokens: sum(parts, tokensOf),
		cachedTokens: sum(parts, ({ cached }) => cached),
		models: group(parts, ({ model }) => model)
			.map(([model, all]) => ({
				model,
				runs: runs.filter(({ models }) => models.some((part) => part.model === model)).length,
				// How long each reply of the model took to begin: his own wait depends on what came before.
				waitMs: quantile(
					all.flatMap(({ firstMs }) => firstMs),
					0.5,
				),
				speed: speedOf(all),
				cost: sum(all, ({ cost }) => cost),
				tokens: sum(all, tokensOf),
			}))
			.sort((a, b) => b.cost - a.cost),
		projects: group(runs, ({ project }) => project)
			.map(([project, all]) => ({ project, runs: all.length, cost: sum(all, costOf) }))
			.sort((a, b) => b.cost - a.cost),
	};
}

/** Too few runs to say what is usual. */
export const USUAL_MIN = 100;

/** What only one of twenty runs passes; without a figure too few are known. */
export type Usual = { readonly cost?: number | undefined; readonly wait?: number | undefined };

export function usualFrom(runs: readonly Counted[]): Usual {
	const limit = (values: readonly number[]) =>
		values.length < USUAL_MIN ? undefined : (quantile(values, 0.95) ?? undefined);
	return {
		cost: limit(runs.map(costOf)),
		wait: limit(runs.flatMap(({ by, waitMs }) => (by === "person" && waitMs !== null ? [waitMs] : []))),
	};
}

export const isExpensive = (run: Counted, { cost }: Usual): boolean => cost !== undefined && costOf(run) > cost;
/** Only his own wait counts: nobody waits for a helper's first word. */
export const isSlow = ({ by, waitMs }: Counted, { wait }: Usual): boolean =>
	wait !== undefined && by === "person" && waitMs !== null && waitMs > wait;

/** What went wrong with a run, the worst first. */
export function troublesOf(run: Counted, cutoff: number, usual: Usual): Trouble[] {
	const wrong = wentWrong(run, cutoff) === true;
	const out: Trouble[] = [];
	if (run.thumb === "down") out.push("down");
	if (wrong && run.saysDone) out.push("undone");
	if (wrong) out.push(run.unclear > run.corrected ? "unclear" : "corrected");
	if (run.ending === "failed") out.push("failed");
	if (run.stuck !== "") out.push("stuck");
	if (run.unchecked) out.push("unchecked");
	if (isExpensive(run, usual)) out.push("expensive");
	if (isSlow(run, usual)) out.push("slow");
	return out;
}
