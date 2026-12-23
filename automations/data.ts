// What the page asks of the reader's own list (`MyAutomations`) and how it stays right: asked once, and again a moment
// after anything changed, the last answer shown meanwhile. Answers are kept for the page's life by what was asked, so
// Back finds a list as it was left.

import { BACKGROUND_CONTEXT, type Context, withCancel } from "@earendil-works/pi-roam/v1";
import { type Held, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { type Day, type ListedAutomation, type LogFilter, type LogPart, MyAutomations } from "./contract.ts";
import { myZone } from "./words.ts";

const LIST = ["list", "paused", "changed"] as const;

/** The reader's own list, held. */
export type Mine = Held<typeof MyAutomations, typeof LIST>;

/** The reader's own list: every automation they may read, live. */
export const useMine = () => useHeld(MyAutomations, {}, LIST);

/** How long changes gather before the page asks again: a run changes the log a few times as it starts. */
const REST_MS = 250;
/** How soon a question that failed is asked again: the plugin reloads in a moment. */
const AGAIN_MS = 5_000;
/** How many answers are kept. */
const KEPT = 40;

/** The answers by what was asked, each with the mark it was right for. */
const answers = new Map<string, { readonly mark: string; readonly value: unknown }>();

/** What was asked: the newest answer, an older one while a newer is on its way, and whether there is none. */
export type Asked<T> = { readonly value: T | undefined; readonly failed: boolean };

/**
 * The answer to `ask`, which `key` names; asked again when `mark` changes, and a while after it failed. A failure shows
 * only while there is no answer at all. `before`: the key of an answer to show until this one's first is here.
 */
export function useAsked<T>(key: string, mark: string, ask: (ctx: Context) => Promise<T>, before?: string): Asked<T> {
	const [, shown] = useReducer((count: number) => count + 1, 0);
	const [failed, setFailed] = useState<string>();
	// Asked of what is held now: after a reload of the plugin that is another object.
	const latest = useRef(ask);
	useLayoutEffect(() => {
		latest.current = ask;
	});
	useEffect(() => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		let timer: ReturnType<typeof setTimeout>;
		const start = () => {
			latest.current(context).then(
				(value) => {
					if (context.abortSignal?.aborted === true) return;
					answers.delete(key);
					answers.set(key, { mark, value });
					for (const old of answers.keys()) if (answers.size > KEPT) answers.delete(old);
					setFailed(undefined);
					shown();
				},
				() => {
					if (context.abortSignal?.aborted === true) return;
					setFailed(key);
					timer = setTimeout(start, AGAIN_MS);
				},
			);
		};
		timer = setTimeout(start, answers.has(key) ? REST_MS : 0);
		return () => {
			clearTimeout(timer);
			cancel();
		};
	}, [key, mark]);
	const known = answers.get(key) ?? (before === undefined ? undefined : answers.get(before));
	return { value: known?.value as T | undefined, failed: known === undefined && failed === key };
}

/** What changes the planned times: the automations as they are now. */
const schedulesOf = (list: readonly ListedAutomation[]) =>
	list.map((row) => `${row.automation} ${row.enabled} ${row.nextAt} ${JSON.stringify(row.source)}`).join("\n");

/** Changes when anything a list of runs shows may have. */
export const useMark = ({ data: { list, changed, paused } }: Mine) =>
	useMemo(() => `${changed} ${paused}\n${schedulesOf(list)}`, [list, changed, paused]);

/** `count` parts of the log that fits `filter`, as one; the parts before the last show while it is on its way. */
export function useLog(mine: Mine, filter: LogFilter, count: number): Asked<LogPart> {
	const timeZone = myZone();
	const mark = useMark(mine);
	const keyOf = (parts: number) => `log ${timeZone} ${parts} ${JSON.stringify(filter)}`;
	const before = count > 1 ? keyOf(count - 1) : undefined;
	return useAsked(
		keyOf(count),
		mark,
		async (ctx) => {
			const { runs } = mine.plain;
			// What is here and still right goes on; else all of it is asked again.
			const known = before === undefined ? undefined : answers.get(before);
			const right = known?.mark === mark ? (known.value as LogPart) : undefined;
			let whole = right ?? (await runs({ filter, timeZone }, ctx));
			for (let parts = right === undefined ? 1 : count - 1; parts < count && whole.next !== ""; parts++) {
				const part = await runs({ filter, timeZone, after: whole.next }, ctx);
				whole = { ...part, days: joined(whole.days, part.days) };
			}
			return whole;
		},
		before,
	);
}

/** The days of two parts, the day both have as one. */
function joined(first: readonly Day[], then: readonly Day[]): Day[] {
	const [last, next] = [first.at(-1), then[0]];
	if (last === undefined || next === undefined || last.date !== next.date) return [...first, ...then];
	const day = { ...last, runs: [...next.runs, ...last.runs], many: [...last.many, ...next.many] };
	return [...first.slice(0, -1), day, ...then.slice(1)];
}

/** The calendar's `count` days from `from` on. */
export function useDays(mine: Mine, from: string, count: number) {
	const timeZone = myZone();
	return useAsked(`days ${timeZone} ${from} ${count}`, useMark(mine), (ctx) =>
		mine.plain.days({ from, count, timeZone }, ctx),
	);
}

/** How often the summary is asked for though nothing changed: a failure is of the last 24 hours only so long. */
const SUMMARY_MS = 5 * 60_000;

/** What the head and the bars say, at `now`. */
export const useSummary = (mine: Mine, now: number) =>
	useAsked("summary", `${Math.floor(now / SUMMARY_MS)} ${useMark(mine)}`, (ctx) => mine.plain.summary({}, ctx));
