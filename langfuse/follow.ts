// Follows a chat on its own worker and hands its finished runs over. What is left to do is always told by the server's
// bookmark, so a worker that stopped at any moment goes on where it was. Beside that it listens to the answers being
// written, for when their first words arrive: nobody stores that.

import {
	type Context,
	epochOf,
	isChordError,
	type Reference,
	reportError,
	type SessionId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type Conversation,
	type ConversationId,
	type ConversationRecord,
	type Cursor,
	type EntryId,
	type EntryRecord,
	type Harness,
	LiveDoc,
	UsageDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { answerKey } from "./answer-key.ts";
import { REPLY_WITHIN } from "./numbers.ts";
import { ENDINGS, PIECE_MAX, type RunFeed, type RunNumbers } from "./own.ts";
import { type About, type Recorded, recordOf, replySpanOf, replyTo, type Span, traceOf } from "./record.ts";
import { answerOf, type Run, runsOf, saidIn } from "./runs.ts";

const PAGE = 32;
/** How long finished chats' times are kept: the runs they belong to are handed over by then. */
const ARRIVALS_MAX = 2_000;
const AGAIN_MS = 1_000;
const FAILED_MAX_MS = 60_000;

type Arrival = { first?: number; words?: number };
type Feed = Reference<typeof RunFeed>;

export class Follower {
	readonly #session: SessionId;
	readonly #harness: Harness;
	readonly #feed: Feed;
	readonly #arrivals = new Map<number, Arrival>();
	readonly #listening = new Map<ConversationId, Listening>();
	/** The answers already begun when listening to them began. */
	readonly #missed = new Set<number>();
	/** How far the run at work in a conversation was looked at, and whether its answer is there. */
	readonly #open = new Map<ConversationId, { through: number; answered: boolean }>();
	readonly #dirty = new Set<ConversationId>();
	#all = true;
	#wake = Promise.withResolvers<void>();

	constructor(session: SessionId, harness: Harness, feed: Feed) {
		this.#session = session;
		this.#harness = harness;
		this.#feed = feed;
	}

	/** Follows until `context` ends. `busy`: whether something is being handed over. */
	async run(busy: (working: boolean) => void, context: Context): Promise<void> {
		const observed = this.#harness.observeCommits({
			advance: ({ changes }) => {
				for (const change of changes) {
					if (change.type === "entry") this.#mark(change.value.conversationId);
					if (change.type === "conversation") this.#mark(change.value.id);
				}
			},
			end: () => {},
		});
		// A server that comes back may wait for this chat's word: everything is looked at again.
		const connected = await this.#feed.state.watch(context);
		connected.start(async (call) => {
			if (call.kind !== "value" || call.value.kind !== "live") return;
			this.#all = true;
			this.#wake.resolve();
		});
		let fails = 0;
		try {
			for (;;) {
				context.abortSignal?.throwIfAborted();
				const all = this.#all;
				const marked = [...this.#dirty];
				this.#all = false;
				this.#dirty.clear();
				this.#wake = Promise.withResolvers();
				busy(true);
				let wait = 0;
				try {
					const records = await this.#conversations(context);
					for (const record of all ? records.values() : marked.flatMap((id) => records.get(id) ?? [])) {
						await this.#listen(record.id, context);
						if (await this.#handOver(record, records, context)) wait = AGAIN_MS;
					}
					// Said after each look, so a chat that is up to date isn't opened again at the server's next start.
					// Not while a run goes on: cut off now, its chat has to be opened again.
					if (wait === 0 && this.#open.size === 0) await this.#feed.settled({}, context);
					fails = 0;
				} catch (error) {
					if (context.abortSignal?.aborted === true) return;
					fails += 1;
					wait = Math.min(AGAIN_MS * 2 ** fails, FAILED_MAX_MS);
					if (all) this.#all = true;
					for (const id of marked) this.#dirty.add(id);
					// Said once: a server that reloads is back in a moment.
					if (fails === 5) reportError("langfuse: a chat's runs weren't handed over", wordless(error), context);
				} finally {
					busy(false);
				}
				await this.#pause(wait, context);
			}
		} catch (error) {
			if (context.abortSignal?.aborted !== true) throw error;
		} finally {
			observed.detach();
			await connected.stop();
			for (const { detach } of this.#listening.values()) detach();
			this.#listening.clear();
		}
	}

	#mark(id: ConversationId): void {
		this.#dirty.add(id);
		this.#wake.resolve();
	}

	/** Until something changes; with `wait` at most so long. */
	async #pause(wait: number, context: Context): Promise<void> {
		// Ended already: nobody would say so again.
		context.abortSignal?.throwIfAborted();
		const ended = withCancel(context);
		const timer = wait === 0 ? undefined : setTimeout(() => this.#wake.resolve(), wait);
		try {
			await Promise.race([
				this.#dirty.size > 0 && wait === 0 ? undefined : this.#wake.promise,
				new Promise<never>((_resolve, reject) =>
					ended.context.abortSignal?.addEventListener("abort", () => reject(new Error("ended")), { once: true }),
				).catch(() => {}),
			]);
		} finally {
			clearTimeout(timer);
			ended.cancel();
		}
	}

	async #conversations(context: Context): Promise<ReadonlyMap<ConversationId, ConversationRecord>> {
		const all = new Map<ConversationId, ConversationRecord>();
		let cursor: Cursor | undefined;
		do {
			const page = await this.#harness.commit((tx) => tx.scanConversations({}, 200, cursor), context);
			for (const record of page.items) all.set(record.id, record);
			cursor = page.next;
		} while (cursor !== undefined);
		return all;
	}

	/** Notes when each answer of conversation `id` begins and when its first words come. */
	async #listen(id: ConversationId, context: Context): Promise<void> {
		if (this.#listening.has(id)) return;
		let working = false;
		const look = (live: LiveNow | undefined) => {
			const message = live?.generation?.message;
			if (message !== undefined) this.#heard(message);
			const now = live?.run !== undefined;
			// The run is over: the last one can be handed over.
			if (working && !now) this.#mark(id);
			working = now;
		};
		const observation = await this.#harness.observeDoc(
			LiveDoc,
			id,
			{ advance: (call) => look(call.kind === "value" ? (call.value as LiveNow) : undefined), end: () => {} },
			context,
		);
		// None before its first run: asked again with its next entry.
		if (observation === undefined) return;
		const live = observation.value as LiveNow;
		this.#listening.set(id, {
			from: Date.now(),
			clean: live.generation?.message === undefined,
			detach: () => observation.detach(),
		});
		// What shows already came at a time nobody noted.
		const begun = live.generation?.message;
		if (begun !== undefined && shown(begun).length > 0 && typeof begun.timestamp === "number")
			this.#missed.add(begun.timestamp);
		look(live);
	}

	#heard(message: LiveMessage): void {
		const { timestamp, content } = message;
		if (typeof timestamp !== "number" || !Array.isArray(content) || this.#missed.has(timestamp)) return;
		const known = this.#arrivals.get(timestamp) ?? {};
		const now = Date.now();
		const parts = shown(message);
		if (known.first === undefined && parts.length > 0) known.first = now;
		if (known.words === undefined && parts.some(({ type }) => type === "text")) known.words = now;
		if (known.first === undefined) return;
		this.#arrivals.set(timestamp, known);
		for (const oldest of this.#arrivals.keys()) {
			if (this.#arrivals.size <= ARRIVALS_MAX) break;
			this.#arrivals.delete(oldest);
		}
	}

	/** When the replies of `run` arrived: one listened to that never showed a piece came whole, at its end. */
	#arrivalsOf(id: ConversationId, run: Run): ReadonlyMap<number, Arrival> {
		const listening = this.#listening.get(id);
		if (listening === undefined) return new Map();
		const out = new Map<number, Arrival>();
		for (const step of run.steps) {
			if (step.kind !== "reply") continue;
			const { timestamp, durationMs = 0 } = step.message;
			if (this.#missed.has(timestamp)) continue;
			const end = timestamp + durationMs;
			const known = this.#arrivals.get(timestamp);
			if (known !== undefined) out.set(timestamp, { ...known, words: known.words ?? end });
			else if (timestamp >= listening.from || (listening.clean && end >= listening.from))
				out.set(timestamp, { first: end, words: end });
		}
		return out;
	}

	/** Hands over what conversation `record` has finished; whether to look again soon. */
	async #handOver(
		record: ConversationRecord,
		records: ReadonlyMap<ConversationId, ConversationRecord>,
		context: Context,
	): Promise<boolean> {
		const conversation = await this.#harness.conversation(record.id, context);
		if (conversation === undefined) return false;
		const key = conversationKey(record.id);
		const atRest = async () => (await this.#harness.snapshot(LiveDoc, record.id, context))?.run === undefined;
		// Asked before and after: only then nothing began or ended while the newest entry was read.
		const rested = await atRest();
		const upper = (await conversation.entries({}, 1, undefined, context)).items[0]?.id ?? 0;
		// Read between the two: what a run after this one costs isn't in it.
		const spent = totalOf(await this.#harness.snapshot(UsageDoc, record.id, context));
		const idle = rested && (await atRest());
		const seen = this.#open.get(record.id);
		// While the agent works and nobody wrote, nothing can be over: only the new entries are read, not the whole run.
		if (!idle && seen !== undefined && (await this.#workedOn(conversation, seen, upper, context)))
			return seen.answered;
		this.#open.delete(record.id);
		const about = await this.#feed.about({ conversation: key }, context);
		if (upper <= about.through) return rested !== idle;
		if (!about.on) {
			// Read on from here once it is on again: what was done meanwhile is never recorded, nor quoted by a later run.
			if (idle)
				await this.#feed.left({ conversation: key, through: upper, from: upper + 1, counted: spent }, context);
			// Looked at again once the run is over (`#listen`).
			return rested !== idle;
		}
		// A fork has its past from another conversation, which hands it over itself.
		const inherited = record.parent?.at ?? 0;
		const begin = Math.max(about.from, inherited + 1, 1);
		let { counted } = about;
		/** What the run handed over last cost with its upkeep, when something came after its end: it is taken again. */
		let again = about.counted - about.before;
		let before: Run | undefined;
		const take = async (run: Run, last: boolean) => {
			if (run.last <= about.through) {
				before = run;
				return;
			}
			const own = run.steps.reduce(
				(sum, step) => sum + (step.kind === "reply" ? step.message.usage.cost.total : 0),
				0,
			);
			// What Pi Roam spent beside the replies shows once nothing goes on: it counts with the last run.
			const taken = run.start.entry === about.from && about.through > 0;
			const base = taken ? about.before : counted;
			const upkeep =
				record.parent !== undefined ? 0 : last && idle ? cents(spent - base - own) : taken ? cents(again - own) : 0;
			const known: About = {
				session: this.#session,
				conversation: key,
				chat: about.chat,
				project: about.project,
				parent: await this.#parentOf(run, records, context),
				imported: run.start.at < about.since,
				upkeep,
			};
			const recorded = await recordOf(run, known, this.#arrivalsOf(record.id, run));
			counted = base + own + upkeep;
			again = 0;
			await this.#put(recorded.trace, recorded.spans, context);
			const reply = await this.#reply(before, run, known, context);
			try {
				await this.#feed.done(
					{ run: numbersOf(run, recorded, known), counted, before: base, replyTo: reply },
					context,
				);
			} catch (error) {
				// Never taken as it is: left out, so it doesn't hold up the ones after it.
				if (!isChordError(error, "invalid")) throw error;
				reportError("langfuse: a run can't be kept", wordless(error), context);
				await this.#feed.left({ conversation: key, through: run.last, from: run.last + 1, counted }, context);
			}
			before = run;
		};
		let entries: EntryRecord[] = [];
		for await (const page of pages(conversation, begin, upper, context)) {
			entries.push(...page);
			// Every run but the last is over; its entries aren't needed any more.
			const runs = runsOf(entries, false);
			for (const run of runs.slice(0, -1)) await take(run, false);
			const open = runs.at(-1);
			if (runs.length > 1 && open !== undefined) entries = entries.filter(({ id }) => id >= open.start.entry);
		}
		const [last] = runsOf(entries, idle);
		if (last !== undefined && idle) await take(last, true);
		// Its answer may be there before Pi Roam says the run is over.
		const answered = !idle && last?.steps.at(-1)?.kind === "reply" && runsOf(entries, true)[0]?.ending === "answered";
		if (!idle) this.#open.set(record.id, { through: upper, answered });
		return answered || rested !== idle;
	}

	/** Reads what came since `seen`, up to `upper`; whether all of it is the agent's own work on the same run. */
	async #workedOn(
		conversation: Conversation,
		seen: { through: number; answered: boolean },
		upper: number,
		context: Context,
	): Promise<boolean> {
		if (upper <= seen.through) return true;
		for await (const page of pages(conversation, seen.through + 1, upper, context))
			for (const entry of page) {
				if (saidIn(entry) !== undefined) return false;
				const message = entry.model?.[0];
				if (message?.role === "assistant") seen.answered = message.stopReason === "stop";
				else if (message !== undefined) seen.answered = false;
			}
		seen.through = upper;
		return true;
	}

	async #put(trace: string, spans: readonly Span[], context: Context): Promise<void> {
		let piece: string[] = [];
		let size = 0;
		let part = 0;
		const send = async () => {
			if (piece.length === 0) return;
			try {
				await this.#feed.put({ trace, part: `${part}`, body: `[${piece.join(",")}]` }, context);
			} catch (error) {
				// Never taken as it is: the run goes on without this piece, and the ones after it aren't held up.
				if (!isChordError(error, "invalid")) throw error;
				reportError("langfuse: a piece of a run can't be kept", wordless(error), context);
			}
			part += 1;
			piece = [];
			size = 0;
		};
		for (const span of spans) {
			const text = JSON.stringify(span);
			if (size + text.length > PIECE_MAX) await send();
			piece.push(text);
			size += text.length + 1;
		}
		await send();
	}

	/** His message, when it follows an answer: the span that puts it with that answer's run, and the text for Jev. */
	async #reply(before: Run | undefined, run: Run, about: About, context: Context) {
		if (before === undefined || run.start.by !== "person" || run.start.text === "") return null;
		if (answerOf(before) === undefined || run.start.at - before.endedAt > REPLY_WITHIN) return null;
		const trace = traceOf(about.session, about.conversation, before.start.entry);
		const text = replyTo(before, run.start.text);
		const span = replySpanOf(trace, about, text, run.start.at);
		await this.#feed.put({ trace, part: "reply", body: JSON.stringify([span]) }, context);
		return { trace, text, at: epochOf(run.start.at) };
	}

	/** The run that started a helper's: the one its parent conversation was at when the helper got its message. */
	async #parentOf(
		run: Run,
		records: ReadonlyMap<ConversationId, ConversationRecord>,
		context: Context,
	): Promise<string> {
		if (run.start.by !== "agent" || !/^\d+$/.test(run.start.who)) return "";
		const parent = records.get(conversationId(run.start.who as Parameters<typeof conversationId>[0]));
		if (parent === undefined) return "";
		const key = conversationKey(parent.id);
		const known = await this.#feed.runAt({ conversation: key, at: epochOf(run.start.at) }, context);
		// The parent's own run usually still goes on: then nobody handed it over yet.
		const { through } = await this.#feed.about({ conversation: key }, context);
		const conversation = await this.#harness.conversation(parent.id, context);
		if (conversation === undefined) return known;
		let entries: EntryRecord[] = [];
		for await (const page of pages(conversation, through + 1, Number.MAX_SAFE_INTEGER, context)) {
			entries.push(...page);
			const runs = runsOf(entries, false);
			const at = runs.findLast(({ start }) => start.at <= run.start.at);
			const past = runs.some(({ start }) => start.at > run.start.at);
			if (past) return at === undefined ? known : traceOf(this.#session, key, at.start.entry);
			const open = runs.at(-1);
			if (open !== undefined) entries = entries.filter(({ id }) => id >= open.start.entry);
		}
		const open = runsOf(entries, false).findLast(({ start }) => start.at <= run.start.at);
		return open === undefined ? known : traceOf(this.#session, key, open.start.entry);
	}
}

/** A conversation listened to: since when, and whether nothing of an answer showed yet at that moment. */
type Listening = { readonly from: number; readonly clean: boolean; detach(): void };

type LiveMessage = NonNullable<NonNullable<LiveNow["generation"]>["message"]>;
/** The parts of an answer that hold something to see. */
const shown = ({ content }: LiveMessage) =>
	(Array.isArray(content) ? (content as NonNullable<LiveMessage["content"]>) : []).filter(
		(part) =>
			part.type === "toolCall" ||
			(typeof part.text === "string" && part.text.trim() !== "") ||
			(typeof part.thinking === "string" && part.thinking.trim() !== ""),
	);

type LiveNow = {
	readonly run?: unknown;
	readonly generation?: {
		readonly message?: {
			readonly timestamp?: unknown;
			readonly content?: readonly {
				readonly type?: unknown;
				readonly text?: unknown;
				readonly thinking?: unknown;
			}[];
		};
	};
};

async function* pages(conversation: Conversation, from: number, to: number, context: Context) {
	let next = from;
	while (next <= to) {
		context.abortSignal?.throwIfAborted();
		const { items } = await conversation.entries(
			{
				minEntryId: next as EntryId,
				...(to === Number.MAX_SAFE_INTEGER ? {} : { maxEntryId: to as EntryId }),
				order: "ascending",
			},
			PAGE,
			undefined,
			context,
		);
		const last = items.at(-1);
		if (last === undefined) return;
		yield items;
		next = last.id + 1;
	}
}

type Usage = { readonly models: Readonly<Record<string, Spend>>; readonly tools: Readonly<Record<string, Spend>> };
type Spend = { readonly cost: { readonly total: number } };
const totalOf = (usage: Usage | undefined): number =>
	[...Object.values(usage?.models ?? {}), ...Object.values(usage?.tools ?? {})].reduce(
		(sum, { cost }) => sum + cost.total,
		0,
	);
/** What is left of a sum of many small amounts below this is rounding. */
const cents = (amount: number): number => (amount < 0.0001 ? 0 : amount);

function numbersOf(run: Run, { trace, figures }: Recorded, about: About): RunNumbers {
	const answer = answerOf(run);
	return {
		trace,
		conversation: about.conversation,
		first: run.start.entry,
		last: run.last,
		by: run.start.by,
		who: run.start.who.slice(0, 200),
		parent: about.parent,
		startedAt: epochOf(run.start.at),
		endedAt: epochOf(run.endedAt),
		ending: (ENDINGS as readonly string[]).includes(run.ending) ? (run.ending as RunNumbers["ending"]) : "stopped",
		answerAt: epochOf(answer?.at ?? 0),
		answerKey: answer === undefined ? "" : answerKey(answer.text),
		models: figures.models.map((part) => ({ ...part, firstMs: [...part.firstMs] })),
		cost: figures.cost,
		upkeep: about.upkeep,
		waitMs: figures.waitMs,
		calls: figures.calls,
		errors: Object.entries(figures.errors).map(([tool, count]) => ({ tool: tool.slice(0, 200), count })),
		stuck: figures.stuck.slice(0, 200),
		unchecked: figures.unchecked,
		saysDone: figures.saysDone,
		during: figures.during,
		imported: about.imported,
	};
}

/** An error without what it was about: a chat's words can be in it. */
const wordless = (error: unknown): Error =>
	new Error(error instanceof Error ? `${error.name}: ${error.message.slice(0, 120)}` : "failed");
