// What it learns replies from, and what it learned (`LessonsStore`): each suggestion beside what he really sent, his words
// at Reject, and the lessons of each Inbox. Of other people it holds nothing but what a suggestion repeats of them. The
// texts go after 14 days; that a suggestion was used, and whether unchanged, is counted for 28.

import { randomUUID } from "node:crypto";
import {
	arr,
	bool,
	type ColumnsOf,
	type EpochMs,
	eq,
	type FacetHost,
	int,
	lte,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type RowOf,
	type SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { ownWords, sameWords } from "../places/gmail.ts";
import type { PlaceId } from "../places/types.ts";
import { needsPlugin } from "../plugin.ts";
import { channelOf, SIDES, type Side, sideOf } from "../sides.ts";
import { LESSONS_MAX, Lesson, NEW_LESSON, Where } from "./forms.ts";

const Time = int<EpochMs>({ min: 0 });
const NEVER = 0 as EpochMs;
const SideOf = oneOf(...SIDES);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long words of his at Reject wait for more. */
export const GATHER_MS = 2 * MINUTE;
/** How long it is looked for what became of a suggestion; then what he saved counts. */
const WAITS_MS = 3 * DAY;
/** How long the texts stay, and how long it is counted. */
const TEXTS_MS = 14 * DAY;
const COUNTED_MS = 28 * DAY;
/** The most pairs of one look, and how often one is given. */
const ITEMS_MAX = 10;
const TRIES_MAX = 3;
/** When a look that failed is tried again. */
const AGAIN_MS = 60 * MINUTE;
/** The most a text of a pair holds: a reply is never longer than this in what can be learned from it. */
const TEXT_MAX = 6_000;
/** How many lessons he removed are remembered for each Inbox. */
const REMOVED_MAX = 60;
const PAGE = 500;

/** Something to learn from, for the agent. */
export const Item = obj({
	id: str(),
	from: oneOf("reject", "change"),
	place: str<PlaceId>(),
	suggested: str(),
	/** What he sent, or saved. */
	sent: str(),
	/** What he said at Reject. */
	words: str(),
});

/** Something to learn from (see `Item`). */
export type Item = Static<typeof Item>;

/** One look for lessons: an Inbox, what is new, and what it learned and may not learn again. */
export const Look = obj({ side: SideOf, items: arr(Item), lessons: arr(Lesson), removed: arr(str()) });

/** One look for lessons (see `Look`). */
export type Look = Static<typeof Look>;

/** Where a conversation is, and with whom: a lesson never names them. */
const ADDRESS = { talk: str(), place: str<PlaceId>(), account: str(), key: str() };
const Address = obj(ADDRESS);
const Refused = obj({ refused: str() });
const Message = obj({ id: str(), mine: bool(), text: str() });

/** What it learns from and what it learned (see the file's head). */
export const LessonsStore = needsPlugin.local("lessons", {
	version: 1,
	params: {},
	members: {
		/** The lessons of both Inboxes, the newest first. */
		lessons: arr(obj({ side: SideOf, lesson: Lesson })),
		/** The learning chat at work (`workingAt` 0: none is), and why the last one failed. */
		round: obj({ session: str<SessionId>(), workingAt: Time, side: SideOf, problem: str() }),
		counts: obj({ personal: obj({ used: int(), same: int() }), company: obj({ used: int(), same: int() }) }),
		/** A suggestion for the message `version` is on the page. */
		suggested: method(obj({ ...ADDRESS, who: str(), version: str(), text: str(), now: Time })),
		/** He rejected `text`; answers the id to take that back with. */
		rejected: method(
			obj({
				talk: str(),
				who: str(),
				version: str(),
				place: str<PlaceId>(),
				text: str(),
				words: str(),
				now: Time,
			}),
			obj({ id: str() }),
		),
		/** The rejection didn't count: something newer was there. */
		unreject: method(obj({ id: str() })),
		/** Everything he said at Reject about replies to this message, the oldest first. */
		said: method(obj({ talk: str(), version: str() }), arr(str())),
		/** He saved `text` as his draft in `talk`, where `suggested` stood (`""`: nothing did). */
		saved: method(obj({ talk: str(), suggested: str(), text: str(), now: Time })),
		/** What stands in `talk` now: his first answer after the suggestion's message is what he sent. */
		heard: method(obj({ talk: str(), messages: arr(Message), now: Time })),
		/** Drafts he saved and that weren't seen going out yet. */
		unsent: method(obj({}), arr(Address)),
		/** Takes what is new of one Inbox for a look; `null`: nothing is. */
		take: method(obj({ now: Time }), union([Look, nul()])),
		/** Takes back what was given to an agent that never began. */
		giveBack: method(obj({})),
		started: method(obj({ session: str<SessionId>(), side: SideOf, now: Time })),
		/** The look ended; `problem`: why it didn't work (`""`: it did). */
		ended: method(obj({ side: SideOf, problem: str(), now: Time })),
		/** A lesson of the agent's. */
		learn: method(obj({ ...NEW_LESSON, now: Time }), Refused),
		/** A lesson he wrote or changed (`id` `""`: a new one). */
		keep: method(obj({ side: SideOf, id: str(), text: str(), where: Where, now: Time }), Refused),
		/** He removed a lesson, or takes that back. */
		remove: method(obj({ side: SideOf, id: str(), gone: bool(), now: Time }), Refused),
		rounds: method(obj({}), arr(obj({ session: str<SessionId>(), at: Time, archived: bool() }))),
		roundGone: method(obj({ session: str<SessionId>(), archived: bool() })),
		tick: method(obj({ now: Time })),
	},
});

/**
 * `waits`: for what he sends. `ready`: to be learned from. `asking`: with the agent. `done`: looked at, or nothing to
 * learn.
 */
type State = "waits" | "ready" | "asking" | "done";

const Pairs = needsPlugin.table("pairs", {
	version: 1,
	columns: {
		id: str(),
		talk: str(),
		version: str(),
		place: str<PlaceId>(),
		account: str(),
		key: str(),
		who: str(),
		source: str<"reject" | "change">(),
		suggested: str(),
		/** What he saved, then what he sent (`""`: neither yet). */
		sent: str(),
		words: str(),
		at: int<EpochMs>(),
		state: str<State>(),
		/** He used it: it was saved or sent; `same`: with the same words. */
		used: bool(),
		same: bool(),
		tries: int(),
		/** What the agent at work calls it: `1`, `2`. */
		label: str(),
	},
	key: ["id"],
	indexes: { state: ["state", "at"], talk: ["talk"], at: ["at"], used: ["used"] },
});

const Lessons = needsPlugin.table("lessons", {
	version: 1,
	columns: {
		id: str(),
		side: str<Side>(),
		where: str<Where>(),
		text: str(),
		from: str<Lesson["from"]>(),
		at: int<EpochMs>(),
		/** He removed it: it isn't used, and not learned again. */
		gone: bool(),
	},
	key: ["id"],
	indexes: { side: ["side", "gone", "at"], gone: ["gone", "at"] },
});

/** One row: the look under way. */
const Looks = needsPlugin.table("look", {
	version: 1,
	columns: {
		slot: str(),
		session: str<SessionId>(),
		side: str<Side>(),
		workingAt: int<EpochMs>(),
		problem: str(),
		/** Not before this, after one that failed. */
		notBefore: int<EpochMs>(),
	},
	key: ["slot"],
});

const Rounds = needsPlugin.table("look-chats", {
	version: 1,
	columns: { session: str<SessionId>(), at: int<EpochMs>(), archived: bool() },
	key: ["session"],
	indexes: { at: ["at"] },
});

const SLOT = "look";
const FIRST = {
	slot: SLOT,
	session: "" as SessionId,
	side: "personal" as Side,
	workingAt: NEVER,
	problem: "",
	notBefore: NEVER,
};

type Pair = RowOf<ColumnsOf<typeof Pairs>>;

/** A picture or a voice message stands as one word between brackets: no words of his. */
const PLACEHOLDER = /^\[[a-z ]+\]$/;

/** His first answer after message `version`, all its messages together; `""`: none is there. */
export function answerAfter(messages: readonly Static<typeof Message>[], version: string): string {
	const from = messages.findIndex(({ id }) => id === version);
	if (from < 0) return "";
	const rest = messages.slice(from + 1);
	const first = rest.findIndex(({ mine }) => mine);
	if (first < 0) return "";
	const after = rest.slice(first);
	const end = after.findIndex(({ mine }) => !mine);
	return after
		.slice(0, end < 0 ? undefined : end)
		.map(({ text }) => ownWords(text))
		.filter((text) => text !== "" && !PLACEHOLDER.test(text))
		.join("\n\n")
		.trim();
}

/** Whether two lessons say the same, but for full stops and commas. */
const sameLesson = (one: string, other: string): boolean => {
	const bare = (text: string) => text.replace(/[\p{P}\p{S}]/gu, " ");
	return sameWords(bare(one), bare(other));
};

const lineOf = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The names in who wrote, each with its capital: "Mara de Vries" has two. */
const namesOf = (who: string): string[] => who.split(/[^\p{L}'-]+/u).filter((part) => /^\p{Lu}.{2,}/u.test(part));

/** Whether `text` has `name` as a word of its own, whatever its capitals. */
const hasWord = (text: string, name: string): boolean =>
	text
		.toLowerCase()
		.split(/[^\p{L}'-]+/u)
		.some((word) => word.replace(/'s$/, "") === name.toLowerCase());

/** The same text but for spaces and a service's marks (`**bold**`): capitals are his way of writing too. */
const sameText = (one: string, other: string): boolean => {
	const bare = (text: string) =>
		ownWords(text)
			.replace(/[*_`~\\\u200b\ufeff]/g, "")
			.replace(/\s+/g, " ")
			.trim();
	return bare(one) === bare(other);
};

/** What becomes of a pair once `sent` is known: only other words can teach something. */
const judged = ({ suggested }: Pick<Pair, "suggested">, sent: string) => {
	const same = sameText(suggested, sent);
	return { sent, used: true, same, state: same ? "done" : "ready" } as const;
};

/** Serves `LessonsStore` on `host`. */
export function serveLessonsStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LessonsStore, (_params, self) => {
		const pairs = self.table(Pairs);
		const lessons = self.table(Lessons);
		const looks = self.table(Looks);
		const rounds = self.table(Rounds);

		// Index `gone`.
		const there = self.query(
			lessons,
			query(Lessons)
				.where((r) => eq(r.gone, false))
				.orderBy((r) => r.at, "desc"),
			LESSONS_MAX * SIDES.length,
		);
		const lookRow = self.query(
			looks,
			query(Looks).where((r) => eq(r.slot, SLOT)),
			1,
		);
		// Index `used`; those of more than 28 days ago are gone.
		const usedRows = self.query(
			pairs,
			query(Pairs).where((r) => eq(r.used, true)),
			PAGE,
		);

		const lookNow = async (tx: Tx) => (await tx.get(looks, { slot: SLOT })) ?? FIRST;
		const inState = async (tx: Tx, state: State) =>
			(
				await tx.page(
					pairs,
					query(Pairs)
						.where((r) => eq(r.state, state))
						.orderBy((r) => r.at, "asc"),
					PAGE,
				)
			).items;
		const ofTalk = async (tx: Tx, talk: string) =>
			(
				await tx.page(
					pairs,
					query(Pairs).where((r) => eq(r.talk, talk)),
					PAGE,
				)
			).items;
		/** The lessons of `side`, the newest first; `gone`: those he removed. */
		const ofSide = async (tx: Tx, side: Side, gone: boolean) =>
			(
				await tx.page(
					lessons,
					query(Lessons)
						.where((r) => eq(r.side, side))
						.orderBy((r) => r.at, "desc"),
					PAGE,
				)
			).items.filter((row) => row.gone === gone);
		const waiting = async (tx: Tx, talk: string) => (await ofTalk(tx, talk)).find(({ state }) => state === "waits");
		/** Ends the wait of `pair` without having seen what went out: what he saved is his own word on it. */
		const settle = (tx: Tx, pair: Pair) =>
			tx.update(pairs, { id: pair.id }, pair.sent === "" ? { state: "done" } : judged(pair, pair.sent));
		/** Why `text` can't be another lesson of `side` (`""`: it can); `id`: the one it takes the place of. */
		const refusal = async (tx: Tx, side: Side, text: string, id: string) => {
			const present = await ofSide(tx, side, false);
			if (present.some((row) => row.id !== id && sameLesson(row.text, text))) return "That lesson is there already.";
			if (id === "" && present.length >= LESSONS_MAX)
				return `There are ${LESSONS_MAX} lessons already: put this one in the place of another.`;
			return "";
		};
		const putRow = ({ side, ...lesson }: { side: Side } & Lesson) => ({ ...lesson, side, gone: false });

		return {
			lessons: self.derive([there], ([rows]) =>
				rows.map(({ id, side, where, text, from, at }) => ({ side, lesson: { id, where, text, from, at } })),
			),
			round: self.derive([lookRow], ([[row = FIRST]]) => ({
				session: row.session,
				workingAt: row.workingAt,
				side: row.side,
				problem: row.problem,
			})),
			counts: self.derive([usedRows], ([rows]) => {
				const of = (side: Side) => {
					const mine = rows.filter(({ place }) => sideOf(place) === side);
					return { used: mine.length, same: mine.filter(({ same }) => same).length };
				};
				return { personal: of("personal"), company: of("company") };
			}),
			suggested: ({ talk, place, account, key, who, version, text, now }, ctx) =>
				self.tx(async (tx) => {
					const before = await waiting(tx, talk);
					if (before !== undefined) settle(tx, before);
					tx.put(pairs, {
						id: randomUUID(),
						talk,
						version,
						place,
						account,
						key,
						who,
						source: "change",
						suggested: text.slice(0, TEXT_MAX),
						sent: "",
						words: "",
						at: now,
						state: "waits",
						used: false,
						same: false,
						tries: 0,
						label: "",
					});
					return null;
				}, ctx),
			rejected: ({ talk, who, version, place, text, words, now }, ctx) =>
				self.tx((tx) => {
					const id = randomUUID();
					tx.put(pairs, {
						id,
						talk,
						version,
						place,
						account: "",
						key: "",
						who,
						source: "reject",
						suggested: text.slice(0, TEXT_MAX),
						sent: "",
						words,
						at: now,
						state: "ready",
						used: false,
						same: false,
						tries: 0,
						label: "",
					});
					return { id };
				}, ctx),
			unreject: ({ id }, ctx) =>
				self.tx((tx) => {
					tx.delete(pairs, { id });
					return null;
				}, ctx),
			said: ({ talk, version }, ctx) =>
				self.tx(
					async (tx) =>
						(await ofTalk(tx, talk))
							.filter((row) => row.source === "reject" && row.version === version && row.words !== "")
							.sort((a, b) => a.at - b.at)
							.map(({ words }) => words),
					ctx,
				),
			saved: ({ talk, suggested, text, now }, ctx) =>
				self.tx(async (tx) => {
					const pair = await waiting(tx, talk);
					if (pair === undefined) return null;
					// An older suggestion is no measure for an answer to something newer.
					const his = pair.suggested === suggested.slice(0, TEXT_MAX);
					// He may still change it there: what goes out counts, and it is looked for from now on.
					const next = his ? { sent: text.slice(0, TEXT_MAX), at: now } : ({ state: "done" } as const);
					tx.update(pairs, { id: pair.id }, next);
					return null;
				}, ctx),
			heard: ({ talk, messages }, ctx) =>
				self.tx(async (tx) => {
					const pair = await waiting(tx, talk);
					if (pair === undefined) return null;
					// Too long ago to see what he answered: nothing is guessed.
					if (!messages.some(({ id }) => id === pair.version)) {
						if (messages.some(({ mine }) => mine)) tx.update(pairs, { id: pair.id }, { state: "done", sent: "" });
						return null;
					}
					const sent = answerAfter(messages, pair.version);
					if (sent !== "") tx.update(pairs, { id: pair.id }, judged(pair, sent.slice(0, TEXT_MAX)));
					return null;
				}, ctx),
			unsent: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(await inState(tx, "waits"))
							.filter(({ sent }) => sent !== "")
							.map(({ talk, place, account, key }) => ({ talk, place, account, key })),
					ctx,
				),
			take: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const look = await lookNow(tx);
					if (look.workingAt !== NEVER || now < look.notBefore) return null;
					const ready = await inState(tx, "ready");
					// What he sent may be learned from at once; his words at Reject wait a little for more of them.
					const first = ready.find(({ source, at }) => source === "change" || at <= now - GATHER_MS);
					if (first === undefined) return null;
					const side = sideOf(first.place);
					const given = ready.filter(({ place }) => sideOf(place) === side).slice(0, ITEMS_MAX);
					for (const [at, { id, tries }] of given.entries())
						tx.update(pairs, { id }, { state: "asking", tries: tries + 1, label: String(at + 1) });
					return {
						side,
						items: given.map(({ source, place, suggested, sent, words }, at) => ({
							id: String(at + 1),
							from: source,
							place,
							suggested,
							sent,
							words,
						})),
						lessons: (await ofSide(tx, side, false)).map(({ id, where, text, from, at }) => ({
							id,
							where,
							text,
							from,
							at,
						})),
						removed: (await ofSide(tx, side, true)).map(({ text }) => text),
					};
				}, ctx),
			giveBack: (_args, ctx) =>
				self.tx(async (tx) => {
					if ((await lookNow(tx)).workingAt !== NEVER) return null;
					for (const { id, tries } of await inState(tx, "asking"))
						tx.update(pairs, { id }, { state: "ready", tries: Math.max(0, tries - 1) });
					return null;
				}, ctx),
			started: ({ session, side, now }, ctx) =>
				self.tx((tx) => {
					tx.put(rounds, { session, at: now, archived: false });
					tx.put(looks, { ...FIRST, session, side, workingAt: now });
					return null;
				}, ctx),
			ended: ({ side, problem, now }, ctx) =>
				self.tx(async (tx) => {
					for (const { id, tries } of await inState(tx, "asking"))
						tx.update(pairs, { id }, { state: problem === "" || tries >= TRIES_MAX ? "done" : "ready" });
					tx.put(looks, {
						...(await lookNow(tx)),
						side,
						workingAt: NEVER,
						problem,
						notBefore: problem === "" ? NEVER : ((now + AGAIN_MS) as EpochMs),
					});
					return null;
				}, ctx),
			learn: ({ item, text: said, where, replaces, now }, ctx) =>
				self.tx(async (tx) => {
					const text = lineOf(said);
					const given = await inState(tx, "asking");
					const from = given.find(({ label }) => label === item);
					if (from === undefined) return { refused: "`item` isn't one of those you were given." };
					const side = sideOf(from.place);
					const channel = channelOf(from.place);
					if (where !== "all" && where !== "customers" && where !== "partners" && where !== channel)
						return { refused: `This came from ${channel}: it can't hold for ${where}.` };
					if (/https?:|www\.|\S@\S/i.test(text))
						return {
							refused: "A lesson has no address in it: it is about how he answers, not about one person.",
						};
					if (given.flatMap(({ who }) => namesOf(who)).some((name) => hasWord(text, name)))
						return { refused: "A lesson has no name in it: it must hold for other people too." };
					if ((await ofSide(tx, side, true)).some((row) => sameLesson(row.text, text)))
						return { refused: "He removed that lesson: don't learn it again." };
					const old = replaces === "" ? undefined : await tx.get(lessons, { id: replaces });
					if (replaces !== "" && (old === undefined || old.gone || old.side !== side))
						return { refused: "`replaces` isn't one of his lessons." };
					if (old?.from === "me") return { refused: "He wrote that lesson himself: it stays as it is." };
					const refused = await refusal(tx, side, text, replaces);
					if (refused !== "") return { refused };
					if (old !== undefined) tx.delete(lessons, { id: old.id });
					tx.put(lessons, putRow({ id: randomUUID(), side, where, text, from: from.source, at: now }));
					return { refused: "" };
				}, ctx),
			keep: ({ side, id, text: said, where, now }, ctx) =>
				self.tx(async (tx) => {
					const text = lineOf(said);
					const old = id === "" ? undefined : await tx.get(lessons, { id });
					if (id !== "" && (old === undefined || old.gone || old.side !== side))
						return { refused: "That lesson isn't there any more." };
					const refused = await refusal(tx, side, text, id);
					if (refused !== "") return { refused };
					// What he wants again he wants.
					for (const row of await ofSide(tx, side, true))
						if (sameLesson(row.text, text)) tx.delete(lessons, { id: row.id });
					tx.put(
						lessons,
						putRow({ id: old?.id ?? randomUUID(), side, where, text, from: "me", at: old?.at ?? now }),
					);
					return { refused: "" };
				}, ctx),
			remove: ({ side, id, gone }, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(lessons, { id });
					if (old === undefined || old.side !== side) return { refused: "That lesson isn't there any more." };
					if (!gone && old.gone) {
						const refused = await refusal(tx, side, old.text, "");
						if (refused !== "") return { refused };
					}
					tx.update(lessons, { id }, { gone });
					return { refused: "" };
				}, ctx),
			rounds: (_args, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						rounds,
						query(Rounds).orderBy((r) => r.at, "asc"),
						PAGE,
					);
					return items.map(({ session, at, archived }) => ({ session, at, archived }));
				}, ctx),
			roundGone: ({ session, archived }, ctx) =>
				self.tx((tx) => {
					if (archived) tx.update(rounds, { session }, { archived });
					else tx.delete(rounds, { session });
					return null;
				}, ctx),
			tick: ({ now }, ctx) =>
				self.tx(async (tx) => {
					for (const pair of await inState(tx, "waits")) if (pair.at <= now - WAITS_MS) settle(tx, pair);
					// Index `at`.
					const old = await tx.page(
						pairs,
						query(Pairs)
							.where((r) => lte(r.at, (now - TEXTS_MS) as EpochMs))
							.orderBy((r) => r.at, "asc"),
						PAGE,
					);
					for (const { id, at, used, state, suggested } of old.items) {
						if (state === "asking") continue;
						if (!used || at <= now - COUNTED_MS) tx.delete(pairs, { id });
						else if (suggested !== "")
							tx.update(
								pairs,
								{ id },
								{ state: "done", suggested: "", sent: "", words: "", talk: "", account: "", key: "", who: "" },
							);
					}
					for (const side of SIDES)
						for (const { id } of (await ofSide(tx, side, true)).slice(REMOVED_MAX)) tx.delete(lessons, { id });
					return null;
				}, ctx),
		};
	});
}
