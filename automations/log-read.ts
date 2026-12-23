// What the log and the schedules say to people, read in the store's own object (its tables): parts of the log, the
// calendar's days, the head's summary. The caller names the automations the reader may read; nothing else is counted.

import {
	and,
	type Ctx,
	type EpochMs,
	eq,
	gte,
	inArray,
	invalid,
	lt,
	ne,
	type PiRoamPrincipal,
	query,
	type TableOf,
} from "@earendil-works/pi-roam/v1";
import {
	type AutomationId,
	type Day,
	type LogFilter,
	type LogPart,
	type LogRow,
	type Outcome,
	type Planned,
	SINGLE,
	type Summary,
} from "./contract.ts";
import { dateOf, dayOf, daysFrom, startOf } from "./days.ts";
import { readSchedule, type ScheduleTimes } from "./engine/schedule.ts";
import { LOG_COLUMNS, Log } from "./log-store.ts";
import type { StoredAutomation } from "./store.ts";

/** About how many lines a part of the log has, and for how many rows it is read at most. */
const PART = 50;
const PART_ROWS = 2_000;
/** How many of an automation's last runs the bars show. */
const RECENT = 12;
/** How far ahead times are planned. */
const AHEAD_DAYS = 366;
const DAY_MS = 86_400_000;
/** How far ahead a time may come a second time, after the computer's zone changed. */
const AGAIN_MS = 26 * 3_600_000;
/** The most rows read at once. */
const AT_ONCE = 5_000;

const DIDNT_RUN: readonly Outcome[] = ["skipped", "refused"];

/** What the reads need of the store's object. */
export type LogSource = {
	readonly log: TableOf<typeof Log>;
	readonly automations: ReadonlyMap<AutomationId, StoredAutomation>;
	/** Whether the engine has a run of this name. */
	ran(automation: AutomationId, run: string, ctx: Ctx<PiRoamPrincipal>): Promise<boolean>;
	/** A schedule's times of a stretch of days, by both: worked out once. */
	readonly worked: Map<string, readonly number[]>;
	/** The computer's zone. */
	readonly here: string;
	readonly now: number;
};

/** A log's row without the columns only the store reads. */
export function shownRow(row: LogRow): LogRow {
	return Object.fromEntries(LOG_COLUMNS.map((column) => [column, row[column]])) as LogRow;
}

/** Where a part goes on: before a moment (whole days), or after a row (rows one by one). */
const Cursor = { days: /^d(\d+)$/, rows: /^r(.+)$/ };

/** The log's rows that fit `filter`, of the automations in `of`, the newest first. */
function rowsOf(of: readonly AutomationId[], filter: LogFilter, timeZone: string) {
	const own = filter.automation === undefined ? of : of.filter((each) => each === filter.automation);
	let rows = query(Log).where((r) => inArray(r.automation, own));
	if (filter.outcome === "failed") rows = rows.where((r) => eq(r.outcome, "failed"));
	else if (filter.outcome === "skipped") rows = rows.where((r) => inArray(r.outcome, DIDNT_RUN));
	else if (filter.ignored !== true) rows = rows.where((r) => ne(r.outcome, "ignored"));
	const { from, date } = filter;
	if (from === "hand") rows = rows.where((r) => eq(r.byHand, true));
	else if (from !== undefined) rows = rows.where((r) => and(eq(r.source, from), eq(r.byHand, false)));
	if (date !== undefined) rows = between(rows, startOf(date, timeZone), startOf(date, timeZone, 1));
	return rows.orderBy((r) => r.at, "desc");
}
type Rows = ReturnType<typeof rowsOf>;

function between<Q extends Pick<Rows, "where">>(rows: Q, from: number, to: number): Q {
	return rows.where((r) => and(gte(r.at, from as EpochMs), lt(r.at, to as EpochMs))) as unknown as Q;
}

/** Every row of `rows`, read in large pages. */
async function all(source: LogSource, rows: Rows, ctx: Ctx<PiRoamPrincipal>): Promise<LogRow[]> {
	const found: LogRow[] = [];
	for (let after: string | undefined; ; ) {
		const page = await source.log.page(rows, AT_ONCE, ctx, after === undefined ? {} : { after });
		found.push(...page.items.map(shownRow));
		if (page.next === undefined) return found;
		after = page.next;
	}
}

/** A part of the log of `of` (see `LogPart`). */
export async function logPart(
	source: LogSource,
	of: readonly AutomationId[],
	{ filter, timeZone, after = "" }: { filter: LogFilter; timeZone: string; after?: string | undefined },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<LogPart> {
	const { outcome: _any, ...others } = filter;
	const count = (outcome: "failed" | "skipped") => source.log.count(rowsOf(of, { ...others, outcome }, timeZone), ctx);
	const [failed, skipped] = await Promise.all([count("failed"), count("skipped")]);
	const rows = rowsOf(of, filter, timeZone);
	const part = (days: Day[], next: string): LogPart => ({ days, next, failed, skipped });
	// One state or one automation: its runs one by one, however many.
	if (filter.outcome !== undefined || filter.automation !== undefined) {
		const cursor = Cursor.rows.exec(after)?.[1];
		const page = await source.log.page(rows, PART, ctx, cursor === undefined ? {} : { after: cursor });
		const byDate = Map.groupBy(page.items.map(shownRow), (row) => dateOf(row.at, timeZone));
		return part(
			[...byDate].map(([date, own]) => dayOf(date, own, [], true)),
			page.next === undefined ? "" : `r${page.next}`,
		);
	}
	const days: Day[] = [];
	let lines = 0;
	let read = 0;
	let before = Number(Cursor.days.exec(after)?.[1] ?? Number.MAX_SAFE_INTEGER);
	for (;;) {
		const [newest] = (
			await source.log.page(
				rows.where((r) => lt(r.at, before as EpochMs)),
				1,
				ctx,
			)
		).items;
		if (newest === undefined) return part(days, "");
		if (lines >= PART || read >= PART_ROWS) return part(days, `d${before}`);
		const date = dateOf(newest.at, timeZone);
		const [start, end] = [startOf(date, timeZone), startOf(date, timeZone, 1)];
		const own = await all(source, between(rows, start, Math.min(end, before)), ctx);
		// What is still to come today counts for the line, though a log shows none of it.
		const planned = end > source.now && filter.from === undefined ? await plannedIn(source, of, start, end, ctx) : [];
		const day = { ...dayOf(date, own, planned), planned: [] };
		days.push(day);
		lines += day.runs.length + day.many.length;
		read += own.length;
		before = start;
	}
}

/** How many stretches of a schedule's times are kept, and after how many times others get their turn. */
const WORKED = 32;
const TURN = 500;

/** The times of `schedule` from `start` until `end`, whether run already or not. */
async function timesOf(
	{ worked, here }: LogSource,
	schedule: ScheduleTimes,
	start: number,
	end: number,
): Promise<readonly number[]> {
	const key = `${here} ${start} ${end} ${JSON.stringify(schedule)}`;
	const known = worked.get(key);
	if (known !== undefined) return known;
	const read = readSchedule(schedule, here);
	const times: number[] = [];
	for (let at = read.next(start - 1); at !== undefined && at < end; at = read.next(at)) {
		times.push(at);
		// The engine runs on this thread too: a month of every minute is 60,000 times.
		if (times.length % TURN === 0) await new Promise((resolve) => setImmediate(resolve));
	}
	worked.set(key, times);
	for (const old of worked.keys()) if (worked.size > WORKED) worked.delete(old);
	return times;
}

/** The times the schedules of `of` start at from `start` until `end`. */
async function plannedIn(
	source: LogSource,
	of: readonly AutomationId[],
	start: number,
	end: number,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Planned[]> {
	const { automations, here, now, ran } = source;
	const planned: Planned[] = [];
	const until = now + AHEAD_DAYS * DAY_MS;
	for (const automation of of) {
		const row = automations.get(automation);
		if (row === undefined || !row.enabled || row.nextAt === 0 || row.settings.source.kind !== "schedule") continue;
		if (row.nextAt >= end || start >= until) continue;
		const { times } = row.settings.source;
		const schedule = readSchedule(times, here);
		// Its own next time is the first: what ran already isn't planned.
		for (const at of await timesOf(source, times, start, end))
			if (at >= row.nextAt && at < until && (at > now + AGAIN_MS || !(await ran(automation, schedule.run(at), ctx))))
				planned.push({ automation, at: at as EpochMs });
	}
	return planned;
}

/** `count` days from `from` on, what ran and what is planned. */
export async function calendarDays(
	source: LogSource,
	of: readonly AutomationId[],
	{ from, count, timeZone }: { from: string; count: number; timeZone: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Day[]> {
	const { days, starts } = daysFrom(from, count, timeZone);
	const [start, end] = [starts[0]!, starts[count]!];
	const rows = await all(source, between(rowsOf(of, {}, timeZone), start, end), ctx);
	const planned = await plannedIn(source, of, start, end, ctx);
	const perDay = days.map(() => ({ rows: [] as LogRow[], planned: [] as Planned[] }));
	/** The day `at` is in. */
	const day = (at: number) => {
		let [low, high] = [0, count];
		while (high - low > 1) {
			const middle = (low + high) >> 1;
			if (starts[middle]! <= at) low = middle;
			else high = middle;
		}
		return perDay[low]!;
	};
	for (const row of rows) day(row.at).rows.push(row);
	for (const time of planned) day(time.at).planned.push(time);
	return days.map((date, i) => dayOf(date, perDay[i]!.rows, perDay[i]!.planned));
}

/** How far ahead times are planned from `now`. */
export const plannedUntil = (now: number) => (now + AHEAD_DAYS * DAY_MS) as EpochMs;

/** What the head and the bars say of `of`; `paused`: nothing is next. */
export async function summaryOf(
	source: LogSource,
	of: readonly AutomationId[],
	paused: boolean,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Summary> {
	const failed = await source.log.count(
		rowsOf(of, { outcome: "failed" }, "UTC").where((r) => gte(r.at, (source.now - DAY_MS) as EpochMs)),
		ctx,
	);
	const recent = await Promise.all(
		of.map(async (automation) => {
			// Index `newest`.
			const last = query(Log)
				.where((r) => and(eq(r.automation, automation), ne(r.outcome, "ignored")))
				.orderBy((r) => r.at, "desc");
			const { items } = await source.log.page(last, RECENT, ctx);
			return { automation, outcomes: items.map((row) => row.outcome).reverse() };
		}),
	);
	let next: Planned | null = null;
	for (const automation of paused ? [] : of) {
		const row = source.automations.get(automation);
		if (row === undefined || !row.enabled || row.nextAt === 0 || row.settings.source.kind !== "schedule") continue;
		if ((next === null || row.nextAt < next.at) && !runsOften(row, source.here))
			next = { automation, at: row.nextAt };
	}
	return { failed, next, recent };
}

/** Whether schedule `row` runs more than `SINGLE` times in the day from its next time on. */
function runsOften({ settings, nextAt }: StoredAutomation, here: string): boolean {
	if (settings.source.kind !== "schedule") return false;
	const schedule = readSchedule(settings.source.times, here);
	let at: number | undefined = nextAt;
	for (let more = 0; more < SINGLE && at !== undefined; more++) at = schedule.next(at);
	return at !== undefined && at - nextAt < DAY_MS;
}

/** Refuses a time zone that is none. */
export function checkZone(timeZone: string): void {
	try {
		new Intl.DateTimeFormat("en", { timeZone });
	} catch {
		throw invalid("args", `automations: "${timeZone}" is no time zone`);
	}
}
