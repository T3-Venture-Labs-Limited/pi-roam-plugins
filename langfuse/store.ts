// What the server keeps of the runs: a row of numbers for each, where each conversation was left, and, until he marked them
// or Jev judged them, the masked texts of what is asked about. It checks no caller: `server.ts`'s objects admit them.

import {
	and,
	arr,
	bool,
	type ColumnsOf,
	type EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gte,
	int,
	json,
	lt,
	lte,
	method,
	nul,
	num,
	obj,
	oneOf,
	or,
	type PiRoamPrincipal,
	query,
	type RowOf,
	type SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { type Counted, REPLY_WITHIN } from "./numbers.ts";
import { ModelPart, Rating, REASONS, ReplyText, RunNumbers } from "./own.ts";
import { langfusePlugin } from "./plugin.ts";

const Time = int<EpochMs>({ min: 0 });
const NEVER = 0 as EpochMs;
const DAY = 24 * 60 * 60 * 1000;

/** How long a masked text waits for Jev or for his mark. */
const TEXT_MS = 21 * DAY;
/** How often a question is asked anew when no answer came. */
const TRIES = 5;

const Runs = langfusePlugin.table("runs", {
	version: 1,
	columns: {
		trace: str(),
		session: str<SessionId>(),
		conversation: str(),
		first: int(),
		last: int(),
		chat: str(),
		project: str(),
		by: str<RunNumbers["by"]>(),
		who: str(),
		parent: str(),
		startedAt: int<EpochMs>(),
		endedAt: int<EpochMs>(),
		ending: str<RunNumbers["ending"]>(),
		answerAt: int<EpochMs>(),
		answerKey: str(),
		models: json(arr(ModelPart), { version: 1 }),
		cost: num(),
		upkeep: num(),
		/** -1: not measured. */
		waitMs: num(),
		calls: int(),
		errors: json(arr(obj({ tool: str(), count: int() })), { version: 1 }),
		stuck: str(),
		unchecked: bool(),
		saysDone: bool(),
		during: int(),
		imported: bool(),
		/** When he wrote after its answer; 0: not, or too late. */
		replyAt: int<EpochMs>(),
		/** Jev's chances; -1: not judged. */
		corrected: num(),
		unclear: num(),
		/** Which kind of correction; `""`: none told. */
		kind: str(),
		mark: str<"" | "right" | "wrong">(),
		thumb: str<Rating["thumb"]>(),
		reasons: json(arr(oneOf(...REASONS)), { version: 1 }),
		note: str(),
		ratedAt: int<EpochMs>(),
	},
	key: ["trace"],
	indexes: {
		started: ["startedAt", "trace"],
		answered: ["answerAt", "trace"],
		talk: ["session", "conversation", "startedAt", "trace"],
		parent: ["parent", "trace"],
	},
});
type Row = RowOf<ColumnsOf<typeof Runs>>;

/** Where each conversation was left: its last entry handed over and the first of the run that ended there. */
const Left = langfusePlugin.table("left", {
	version: 1,
	columns: {
		session: str<SessionId>(),
		conversation: str(),
		through: int(),
		from: int(),
		counted: num(),
		before: num(),
	},
	key: ["session", "conversation"],
});

/** The masked texts Jev is asked about, and he on a card. */
const Texts = langfusePlugin.table("texts", {
	version: 1,
	columns: {
		trace: str(),
		text: json(ReplyText, { version: 1 }),
		at: int<EpochMs>(),
		/** Jev is yet to be asked. */
		asking: bool(),
		tries: int(),
	},
	key: ["trace"],
	indexes: { asking: ["asking", "trace"] },
});

/** When a chat was last handed over whole. */
const Settled = langfusePlugin.table("settled", {
	version: 1,
	columns: { session: str<SessionId>(), at: int<EpochMs>() },
	key: ["session"],
});

/** One row: when the plugin came here, what Jev cost in which week, and the place made for the weekly run (`""`: none). */
const Desk = langfusePlugin.table("desk", {
	version: 1,
	columns: { slot: str(), since: int<EpochMs>(), week: int<EpochMs>(), spent: num(), place: str() },
	key: ["slot"],
});
const SLOT = "desk";

/** A run as the page and the report read it. */
export const StoredRun = obj({
	...{
		trace: str(),
		session: str<SessionId>(),
		conversation: str(),
		first: int(),
		last: int(),
		chat: str(),
		project: str(),
		by: str<RunNumbers["by"]>(),
		who: str(),
		parent: str(),
		startedAt: Time,
		endedAt: Time,
		ending: str<RunNumbers["ending"]>(),
		answerAt: Time,
		answerKey: str(),
		models: arr(ModelPart),
		cost: num(),
		upkeep: num(),
		waitMs: union([num(), nul()]),
		calls: int(),
		errors: arr(obj({ tool: str(), count: int() })),
		stuck: str(),
		unchecked: bool(),
		saysDone: bool(),
		during: int(),
		imported: bool(),
		replyAt: Time,
		corrected: num(),
		unclear: num(),
		mark: str<"" | "right" | "wrong">(),
		thumb: str<Rating["thumb"]>(),
	},
	kind: str(),
	rating: Rating,
});
export type StoredRun = Static<typeof StoredRun> & Counted;

const storedOf = (row: Row): StoredRun => {
	const { waitMs, reasons, note, ratedAt: _ratedAt, thumb, ...rest } = row;
	return { ...rest, thumb, waitMs: waitMs < 0 ? null : waitMs, rating: { thumb, reasons, note } };
};

const Bookmark = obj({ through: int(), from: int(), counted: num(), before: num() });
const Question = obj({ trace: str(), text: ReplyText });

export const RunsStore = langfusePlugin.local("runs", {
	version: 1,
	params: {},
	members: {
		/** Grows with every change of a run. */
		revision: int(),
		since: method(obj({}), Time),
		left: method(obj({ session: str<SessionId>(), conversation: str() }), Bookmark),
		/** Moves a conversation's bookmark on; never back. */
		leave: method(obj({ session: str<SessionId>(), conversation: str(), bookmark: Bookmark })),
		/**
		 * Keeps a run: `new`, or `again` when it was there and something came after its end; its numbers are then brought up
		 * to date, and what he and Jev said stays. `replyTo`: the run his message is about, whose texts Jev gets.
		 */
		add: method(
			obj({
				session: str<SessionId>(),
				chat: str(),
				project: str(),
				run: RunNumbers,
				bookmark: Bookmark,
				replyTo: union([obj({ trace: str(), text: ReplyText, at: Time }), nul()]),
			}),
			oneOf("new", "again"),
		),
		runAt: method(obj({ session: str<SessionId>(), conversation: str(), at: Time }), str()),
		one: method(obj({ trace: str() }), union([StoredRun, nul()])),
		/** The runs whose answer began at `at` and says what `key` stands for. */
		answers: method(obj({ at: Time, key: str() }), arr(StoredRun)),
		/** The runs `trace` started, and those they started. */
		helpers: method(obj({ trace: str() }), arr(StoredRun)),
		/** The runs begun, or rated, since. */
		lately: method(obj({ since: Time }), arr(StoredRun)),
		between: method(obj({ from: Time, to: Time }), arr(StoredRun)),
		rate: method(obj({ trace: str(), rating: Rating }), bool()),
		mark: method(obj({ trace: str(), wrong: bool() }), bool()),
		/** Every run he said something of and Jev judged, and every judged one with a text for a card. */
		judged: method(obj({}), arr(StoredRun)),
		cards: method(obj({}), arr(Question)),
		/** The next questions for Jev, at most `limit`. */
		questions: method(obj({ limit: int() }), arr(Question)),
		judge: method(
			obj({ trace: str(), corrected: num(), unclear: num(), kind: str(), cost: num(), week: Time }),
			union([StoredRun, nul()]),
		),
		/** No answer came for these. */
		unanswered: method(obj({ traces: arr(str()) })),
		spent: method(obj({ week: Time }), num()),
		/** A question cost something without a verdict. */
		spend: method(obj({ cost: num(), week: Time })),
		place: method(obj({}), str()),
		placed: method(obj({ workspace: str() })),
		settle: method(obj({ session: str<SessionId>() })),
		settledAt: method(obj({ sessions: arr(str<SessionId>()) }), arr(obj({ session: str<SessionId>(), at: Time }))),
		/** Deletes texts nobody needs any more. */
		tidy: method(obj({ now: Time })),
	},
});

export function serveRunsStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RunsStore, (_params, self) => {
		const runs = self.table(Runs);
		const left = self.table(Left);
		const texts = self.table(Texts);
		const settled = self.table(Settled);
		const desk = self.table(Desk);
		const revision = self.writable<number>(0);
		const changed = () => revision.set(revision.value + 1);

		const deskRow = async (tx: Tx) => {
			const row = await tx.get(desk, { slot: SLOT });
			if (row !== undefined) return row;
			const first = { slot: SLOT, since: epochNow(), week: NEVER, spent: 0, place: "" };
			tx.put(desk, first);
			return first;
		};
		const bookmark = async (
			tx: Tx,
			at: { readonly session: SessionId; readonly conversation: string },
			next: Static<typeof Bookmark>,
		) => {
			const now = await tx.get(left, at);
			if (now === undefined || next.through > now.through) tx.put(left, { ...at, ...next });
		};
		const all = async (found: AsyncIterable<Row>) => {
			const out: StoredRun[] = [];
			for await (const row of found) out.push(storedOf(row));
			return out;
		};
		const judgedRows = (tx: Tx) =>
			all(
				tx.rows(
					runs,
					query(Runs).where((r) => gte(r.corrected, 0)),
				),
			);

		return {
			revision: self.derive([revision], ([now]) => now),
			since: async (_args, ctx) => self.tx(async (tx) => (await deskRow(tx)).since, ctx),
			left: (at, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(left, at);
					return row === undefined
						? { through: 0, from: 0, counted: 0, before: 0 }
						: { through: row.through, from: row.from, counted: row.counted, before: row.before };
				}, ctx),
			leave: ({ session, conversation, bookmark: next }, ctx) =>
				self.tx(async (tx) => {
					await bookmark(tx, { session, conversation }, next);
					return null;
				}, ctx),
			add: async ({ session, chat, project, run, bookmark: next, replyTo }, ctx) => {
				const added = await self.tx(async (tx) => {
					await bookmark(tx, { session, conversation: run.conversation }, next);
					const there = await tx.get(runs, { trace: run.trace });
					if (there !== undefined) {
						tx.put(runs, { ...there, ...run, ...measured(there, run) });
						return "again";
					}
					tx.put(runs, {
						...run,
						session,
						chat,
						project,
						waitMs: run.waitMs ?? -1,
						replyAt: NEVER,
						corrected: -1,
						unclear: -1,
						kind: "",
						mark: "",
						thumb: "none",
						reasons: [],
						note: "",
						ratedAt: NEVER,
					});
					if (replyTo !== null) {
						const before = await tx.get(runs, { trace: replyTo.trace });
						// Later than three days his message says nothing of the answer.
						if (
							before !== undefined &&
							before.answerAt !== NEVER &&
							before.replyAt === NEVER &&
							replyTo.at - before.endedAt <= REPLY_WITHIN
						) {
							tx.put(runs, { ...before, replyAt: replyTo.at });
							tx.put(texts, { trace: before.trace, text: replyTo.text, at: epochNow(), asking: true, tries: 0 });
						}
					}
					return "new";
				}, ctx);
				changed();
				return added;
			},
			runAt: ({ session, conversation, at }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						runs,
						query(Runs)
							.where((r) => and(eq(r.session, session), eq(r.conversation, conversation), lte(r.startedAt, at)))
							.orderBy((r) => r.startedAt, "desc"),
						1,
					);
					return items[0]?.trace ?? "";
				}, ctx),
			one: ({ trace }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(runs, { trace });
					return row === undefined ? null : storedOf(row);
				}, ctx),
			answers: ({ at, key }, ctx) =>
				self.tx(
					async (tx) =>
						(
							await all(
								tx.rows(
									runs,
									query(Runs).where((r) => eq(r.answerAt, at)),
								),
							)
						).filter(({ answerKey }) => answerKey === key),
					ctx,
				),
			helpers: ({ trace }, ctx) =>
				self.tx(async (tx) => {
					const found = new Map<string, StoredRun>();
					let next = [trace];
					while (next.length > 0 && found.size < 1_000) {
						const more: string[] = [];
						for (const parent of next)
							for (const run of await all(
								tx.rows(
									runs,
									query(Runs).where((r) => eq(r.parent, parent)),
								),
							)) {
								if (found.has(run.trace) || run.trace === trace) continue;
								found.set(run.trace, run);
								more.push(run.trace);
							}
						next = more;
					}
					return [...found.values()];
				}, ctx),
			lately: ({ since }, ctx) =>
				self.tx(
					(tx) =>
						all(
							tx.rows(
								runs,
								query(Runs).where((r) => or(gte(r.startedAt, since), gte(r.ratedAt, since))),
							),
						),
					ctx,
				),
			between: ({ from, to }, ctx) =>
				self.tx(
					(tx) =>
						all(
							tx.rows(
								runs,
								query(Runs).where((r) => and(gte(r.startedAt, from), lt(r.startedAt, to))),
							),
						),
					ctx,
				),
			rate: async ({ trace, rating }, ctx) => {
				const done = await self.tx(async (tx) => {
					const row = await tx.get(runs, { trace });
					if (row === undefined) return false;
					// Without a thumb there is nothing to give a reason for.
					const { thumb, reasons, note } =
						rating.thumb === "none" ? { thumb: "none" as const, reasons: [], note: "" } : rating;
					tx.put(runs, { ...row, thumb, reasons, note, ratedAt: epochNow() });
					return true;
				}, ctx);
				if (done) changed();
				return done;
			},
			mark: async ({ trace, wrong }, ctx) => {
				const done = await self.tx(async (tx) => {
					const row = await tx.get(runs, { trace });
					if (row === undefined) return false;
					tx.put(runs, { ...row, mark: wrong ? "wrong" : "right" });
					// Its text has done its work.
					const text = await tx.get(texts, { trace });
					if (text?.asking === false) tx.delete(texts, { trace });
					return true;
				}, ctx);
				if (done) changed();
				return done;
			},
			judged: (_args, ctx) => self.tx(judgedRows, ctx),
			cards: (_args, ctx) =>
				self.tx(async (tx) => {
					const judged = new Map((await judgedRows(tx)).map((run) => [run.trace, run]));
					const open: {
						readonly trace: string;
						readonly text: { readonly trace: string } & ReplyTextOf;
						readonly chance: number;
					}[] = [];
					for await (const row of tx.rows(
						texts,
						query(Texts).where((r) => eq(r.asking, false)),
					)) {
						const run = judged.get(row.trace);
						if (run === undefined || run.mark !== "" || run.thumb !== "none") continue;
						open.push({
							trace: row.trace,
							text: { trace: row.trace, ...row.text },
							chance: Math.max(run.corrected, run.unclear),
						});
					}
					return pickCards(open).map(({ trace, text: { trace: _trace, ...text } }) => ({ trace, text }));
				}, ctx),
			questions: ({ limit }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						texts,
						query(Texts).where((r) => eq(r.asking, true)),
						limit,
					);
					return items.map(({ trace, text }) => ({ trace, text }));
				}, ctx),
			judge: async ({ trace, corrected, unclear, kind, cost, week }, ctx) => {
				const run = await self.tx(async (tx) => {
					const now = await deskRow(tx);
					tx.put(desk, spentOn(now, week, cost));
					const text = await tx.get(texts, { trace });
					if (text !== undefined) tx.put(texts, { ...text, asking: false });
					const row = await tx.get(runs, { trace });
					if (row === undefined) return null;
					const next = { ...row, corrected, unclear, kind };
					tx.put(runs, next);
					return storedOf(next);
				}, ctx);
				changed();
				return run;
			},
			unanswered: ({ traces }, ctx) =>
				self.tx(async (tx) => {
					for (const trace of traces) {
						const row = await tx.get(texts, { trace });
						if (row === undefined) continue;
						if (row.tries + 1 >= TRIES) tx.delete(texts, { trace });
						else tx.put(texts, { ...row, tries: row.tries + 1 });
					}
					return null;
				}, ctx),
			spent: ({ week }, ctx) =>
				self.tx(async (tx) => {
					const now = await deskRow(tx);
					return sameWeek(now.week, week) ? now.spent : 0;
				}, ctx),
			spend: ({ cost, week }, ctx) =>
				self.tx(async (tx) => {
					tx.put(desk, spentOn(await deskRow(tx), week, cost));
					return null;
				}, ctx),
			place: (_args, ctx) => self.tx(async (tx) => (await deskRow(tx)).place, ctx),
			placed: ({ workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(desk, { ...(await deskRow(tx)), place: workspace });
					return null;
				}, ctx),
			settle: ({ session }, ctx) =>
				self.tx((tx) => {
					tx.put(settled, { session, at: epochNow() });
					return null;
				}, ctx),
			settledAt: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					const out: { session: SessionId; at: EpochMs }[] = [];
					for (const session of sessions) {
						const row = await tx.get(settled, { session });
						if (row !== undefined) out.push({ session, at: row.at });
					}
					return out;
				}, ctx),
			tidy: ({ now }, ctx) =>
				self.tx(async (tx) => {
					for await (const { trace, at } of tx.rows(texts, query(Texts)))
						if (now - at > TEXT_MS) tx.delete(texts, { trace });
					return null;
				}, ctx),
		};
	});
}

/** What was measured while a run went on: a later look at it no longer can. */
const measured = (there: Row, run: RunNumbers): Pick<Row, "waitMs" | "models" | "imported"> => ({
	waitMs: run.waitMs ?? there.waitMs,
	imported: there.imported,
	models: run.models.map((part) => {
		const before = there.models.find(({ model }) => model === part.model);
		return before === undefined || part.firstMs.length >= before.firstMs.length
			? part
			: { ...part, firstMs: before.firstMs, timedMs: before.timedMs, timedTokens: before.timedTokens };
	}),
});

/** Another time zone moves a week's first hour, not the week. */
const sameWeek = (one: number, other: number): boolean => Math.abs(one - other) < 3 * DAY;
const spentOn = <T extends { readonly week: EpochMs; readonly spent: number }>(
	desk: T,
	week: EpochMs,
	cost: number,
): T => (sameWeek(desk.week, week) ? { ...desk, spent: desk.spent + cost } : { ...desk, week, spent: cost });

type ReplyTextOf = Static<typeof ReplyText>;
export const CARDS_MAX = 60;
/** The chance from which a run is worth a look before any mark exists. */
const LIKELY = 0.5;

/** The runs to put on cards: all that Jev finds likely, and as many it doesn't, spread over them. */
export function pickCards<T extends { readonly trace: string; readonly chance: number }>(open: readonly T[]): T[] {
	const byChance = open.toSorted((a, b) => b.chance - a.chance);
	const likely = byChance.filter(({ chance }) => chance >= LIKELY).slice(0, CARDS_MAX / 2);
	const rest = byChance.filter(({ chance }) => chance < LIKELY);
	const wanted = Math.min(rest.length, Math.max(likely.length, 10));
	const spread = Array.from({ length: wanted }, (_, i) => rest[Math.floor((i * rest.length) / wanted)]!);
	// In an order that gives nothing away: by their ids, which are random.
	return [...likely, ...spread].sort((a, b) => (a.trace < b.trace ? -1 : 1));
}
