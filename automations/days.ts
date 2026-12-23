/// <reference lib="esnext.temporal" />
// The log and the planned times by day (`Day`): the calendar's days and the log's. An automation with more than
// `SINGLE` runs on a day, past and planned together, is one line of it (`Many`), its newest failures beside it on their
// own. Days are those of the reader's clock. Data only, and no reads: the store gives the rows.

import { type AutomationId, type Day, type LogRow, type Many, type Planned, SINGLE } from "./contract.ts";

/** How many failed runs of a line for many stand on their own as well. */
const FAILED_ALONE = 3;

/** The date the clock of `timeZone` shows at `at`: `2026-12-22`. */
export const dateOf = (at: number, timeZone: string): string =>
	Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(timeZone).toPlainDate().toString();

/** When the day `date` begins in `timeZone`, `add` days on. */
export const startOf = (date: string, timeZone: string, add = 0): number =>
	Temporal.PlainDate.from(date).add({ days: add }).toZonedDateTime(timeZone).epochMilliseconds;

/** `count` days from `date` on: each its date and when it begins, and the moment the last one ends. */
export function daysFrom(date: string, count: number, timeZone: string) {
	const first = Temporal.PlainDate.from(date);
	const days = Array.from({ length: count }, (_, add) => first.add({ days: add }).toString());
	return { days, starts: Array.from({ length: count + 1 }, (_, add) => startOf(date, timeZone, add)) };
}

/** The runs and planned times of day `date`, each in the order of its time; `each`: every one on its own. */
export function dayOf(date: string, rows: readonly LogRow[], planned: readonly Planned[], each = false): Day {
	const byTime = <T extends { readonly at: number }>(list: T[]) => list.sort((one, other) => one.at - other.at);
	if (each) return { date, runs: byTime([...rows]), planned: byTime([...planned]), many: [] };
	const counts = new Map<AutomationId, number>();
	for (const { automation } of [...rows, ...planned]) counts.set(automation, (counts.get(automation) ?? 0) + 1);
	const single = ({ automation }: { readonly automation: AutomationId }) => counts.get(automation)! <= SINGLE;
	const runs = rows.filter(single);
	const many: Many[] = [];
	for (const [automation, count] of counts) {
		if (count <= SINGLE) continue;
		const own = rows.filter((row) => row.automation === automation);
		const failed = byTime(own.filter((row) => row.outcome === "failed"));
		runs.push(...failed.slice(-FAILED_ALONE));
		const line = { done: 0, failed: 0, running: 0, skipped: 0, other: 0 };
		for (const { outcome } of own) line[KIND[outcome]]++;
		many.push({ automation, ...line, planned: planned.filter((time) => time.automation === automation).length });
	}
	return { date, runs: byTime(runs), planned: byTime(planned.filter(single)), many };
}

/** Which count of a line for many an outcome belongs to. */
const KIND = {
	starting: "running",
	running: "running",
	waiting: "running",
	done: "done",
	failed: "failed",
	stopped: "other",
	lost: "other",
	started: "other",
	skipped: "skipped",
	refused: "skipped",
	ignored: "other",
} as const satisfies Record<LogRow["outcome"], keyof Omit<Many, "automation" | "planned">>;
