// The log of every run (`LogRow`), a table of its own beside the engine's rows (`Runs` in `store.ts`): those decide what
// starts and keep their shape, so an older version still opens them; this one says how each run ended and is what people
// see. The store writes both in one commit; what the log lacks (runs from before it, or logged by an older version put
// back for a while) is copied in when the server starts (`mended`).

import {
	and,
	bool,
	type EpochMs,
	epochNow,
	eq,
	int,
	NO_TIME,
	query,
	type SessionId,
	type Static,
	str,
	type TableOf,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { AutomationId, type LogRow, type Outcome, type RunRow, type RunSource, type SaidRun } from "./contract.ts";
import { automationsPlugin } from "./plugin.ts";

/** The log's table. */
export const Log = automationsPlugin.table("log", {
	version: 1,
	columns: {
		automation: AutomationId,
		run: str(),
		at: int<EpochMs>(),
		dueAt: int<EpochMs>(),
		source: str<Static<typeof RunSource>>(),
		byHand: bool(),
		outcome: str<Outcome>(),
		reason: str(),
		error: str(),
		summary: str(),
		line: str(),
		endedAt: int<EpochMs>(),
		session: str<SessionId>(),
		conversation: str(),
		entry: int(),
		/** When its session was last asked how it stands (`results.ts`). */
		askedAt: int<EpochMs>(),
		/** Raised over all rows by each change: the newest says whether anything changed. */
		mark: int(),
	},
	key: ["automation", "run"],
	indexes: {
		newest: ["automation", "at"],
		by_outcome: ["automation", "outcome", "at"],
		time: ["at"],
		outcome: ["outcome", "at"],
		mark: ["mark"],
	},
});

/** The columns of a row as `LogRow` has it. */
export const LOG_COLUMNS = [
	"automation",
	"run",
	"at",
	"dueAt",
	"source",
	"byHand",
	"outcome",
	"reason",
	"error",
	"summary",
	"line",
	"endedAt",
	"session",
	"conversation",
	"entry",
] as const satisfies readonly (keyof LogRow)[];

/** How many refused and how many ignored calls an automation's log keeps: strangers can't fill it. */
export const KEPT_CALLS = 100;

/** The reasons of a skipped event that rightly started nothing. */
const IGNORED = new Set(["duplicate", "filtered", "off"]);

/** The outcomes that are an agent's end. */
const ENDS: ReadonlySet<Outcome> = new Set(["done", "failed", "stopped"]);

/** The outcomes of runs whose end isn't known yet. */
export const OPEN: readonly Outcome[] = ["running", "waiting"];

/** How an engine's row stands in the log; `known`: its session tells how it ends (not so for one from before). */
export function outcomeOf({ status, reason }: Pick<RunRow, "status" | "reason">, known: boolean): Outcome {
	switch (status) {
		case "pending":
			return "starting";
		case "delivered":
			return known ? "running" : "started";
		case "skipped":
			return IGNORED.has(reason) ? "ignored" : "skipped";
		case "failed":
			return "failed";
		case "rejected":
			return "refused";
	}
}

/** The moment a schedule's run was planned for, from its line (`2026-12-24T09:00:00+07:00[Asia/Jakarta]`); 0: none. */
function dueOf({ source, summary, test }: Pick<RunRow, "source" | "summary" | "test">): EpochMs {
	if (source !== "schedule" || test) return NO_TIME;
	const at = Date.parse(summary.replace(/\[[^\]]*\]$/, ""));
	return (Number.isNaN(at) ? NO_TIME : at) as EpochMs;
}

/** An engine's row as the log's. */
export function logRowOf(automation: AutomationId, row: RunRow, known = true): LogRow {
	const outcome = outcomeOf(row, known);
	const dueAt = dueOf(row);
	return {
		automation,
		run: row.run,
		// A time that was skipped belongs to its own day, also when Pi only came back days later.
		at: outcome === "skipped" && dueAt !== NO_TIME ? dueAt : row.at,
		dueAt,
		source: row.source,
		byHand: row.test,
		outcome,
		reason: row.reason,
		error: row.error,
		summary: row.summary,
		line: "",
		endedAt: NO_TIME,
		session: row.session,
		conversation: "",
		entry: 0,
	};
}

/** The writes to the store's table `log`, for its transactions. */
export function logWrites(log: TableOf<typeof Log>) {
	/** The next mark (`Log.mark`). */
	const marked = async (tx: Tx): Promise<number> => {
		const newest = await tx.page(
			log,
			query(Log).orderBy((r) => r.mark, "desc"),
			1,
		);
		return (newest.items[0]?.mark ?? 0) + 1;
	};
	const write = async (tx: Tx, row: LogRow) => {
		tx.put(log, { ...row, askedAt: NO_TIME, mark: await marked(tx) });
		if (row.outcome !== "refused" && row.outcome !== "ignored") return;
		const old = await tx.page(
			log,
			// Index `by_outcome`: the oldest first, without the one just written.
			query(Log)
				.where((r) => and(eq(r.automation, row.automation), eq(r.outcome, row.outcome)))
				.orderBy((r) => r.at, "asc"),
			KEPT_CALLS,
		);
		if (old.items.length === KEPT_CALLS) tx.delete(log, { automation: row.automation, run: old.items[0]!.run });
	};
	const change = async (tx: Tx, automation: AutomationId, run: string, set: Partial<LogRow>) => {
		tx.update(log, { automation, run }, { ...set, mark: await marked(tx) });
	};
	return {
		write,
		change,
		/** The engine settled a run: with `delivered` its session goes on with it, unless it told its end already. */
		settled: async (tx: Tx, automation: AutomationId, row: RunRow) => {
			const now = await tx.get(log, { automation, run: row.run });
			if (now === undefined) return write(tx, logRowOf(automation, row));
			if (now.outcome !== "starting") return;
			const { outcome, at, reason, error } = logRowOf(automation, row);
			await change(tx, automation, row.run, { outcome, at, reason, error });
		},
		/**
		 * What session `session` says of a run is kept; `false`: it isn't that session's run, or its end was known. A real
		 * end replaces only what nobody knew, or a failure on the way there (neither has an `endedAt`).
		 */
		said: async (tx: Tx, automation: AutomationId, run: string, session: SessionId, said: SaidRun) => {
			const now = await tx.get(log, { automation, run });
			if (now === undefined || now.session !== session || now.endedAt !== NO_TIME) return false;
			const place = { conversation: said.conversation, entry: said.entry };
			// One from before the log keeps saying so: only its place is news.
			if (now.outcome === "started") await change(tx, automation, run, place);
			// An end whose moment nobody knows is one all the same: the page then says no duration.
			else if (ENDS.has(said.outcome) && said.endedAt === NO_TIME)
				await change(tx, automation, run, { ...said, endedAt: now.at });
			else await change(tx, automation, run, said);
			return true;
		},
		/** Copies row `row` of the engine into the log where the log lacks it, or stands behind it. */
		mended: async (tx: Tx, automation: AutomationId, row: RunRow) => {
			const now = await tx.get(log, { automation, run: row.run });
			if (now === undefined) return write(tx, logRowOf(automation, row, false));
			if (now.outcome === "starting" && row.status !== "pending")
				await change(tx, automation, row.run, { ...logRowOf(automation, row, false) });
		},
		asked: (tx: Tx, automation: AutomationId, run: string) =>
			tx.update(log, { automation, run }, { askedAt: epochNow() }),
	};
}
