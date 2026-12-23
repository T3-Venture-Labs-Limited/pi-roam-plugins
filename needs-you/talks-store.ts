// The people who wait for him, on the server (`TalksStore`): each conversation with its newest messages, what the
// drafting agent said of it, what he did with it, and how each place did. It checks no caller: `own.ts`'s objects admit
// them, and who a reply goes to only ever comes from `found`, which our own reading writes.
//
// A conversation's version is its newest message's id. What he handled stays as a line with that version, so the same
// message never comes back; its texts go 14 days later.

import { createHash } from "node:crypto";
import {
	and,
	arr,
	bool,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	json,
	lte,
	method,
	ne,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	query,
	type RowOf,
	type SessionId,
	type Static,
	str,
	type Tx,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { now as clock } from "./env.ts";
import { NeedsSettings, PlaceState, Talk, TalkMessage, Verdict } from "./own.ts";
import { type Address, type Conversation, MAILBOXES, type PlaceId } from "./places/types.ts";
import { needsPlugin } from "./plugin.ts";

const Time = int<EpochMs>({ min: 0 });
const NEVER = 0 as EpochMs;

/** What he starts with. */
export const FIRST_SETTINGS: NeedsSettings = {
	times: ["11:00", "13:00", "15:00", "17:00", "19:00"],
	off: [],
	model: null,
	autoTasks: false,
};

/** How often a conversation without a verdict is given to the agent. */
const ASKS_MAX = 2;
/** The most conversations of one batch. */
const BATCH_MAX = 40;
const LISTED_MAX = 500;

/** Why he wants another draft. */
const Why = oneOf("tone", "long", "words", "wanted");
type Why = Static<typeof Why>;
/** Why a conversation without a verdict stands among the replies: he asked for another draft, or it was one before. */
type Again = Why | "newer";

/** A conversation for the drafting agent. */
export const Asked = obj({
	talk: str(),
	version: str(),
	place: str<PlaceId>(),
	who: str(),
	subject: str(),
	bulk: bool(),
	messages: arr(TalkMessage),
	/** The draft he rejected and why; `wanted`: he brought a skipped one back, so it is a reply. */
	again: union([obj({ why: Why, draft: str() }), nul()]),
});

/** A conversation for the drafting agent (see `Asked`). */
export type Asked = Static<typeof Asked>;

/** A conversation being saved: where, and his words. */
export const Saving = obj({
	talk: str(),
	version: str(),
	text: str(),
	/** The suggestion that stood there. */
	draft: str(),
	/** The task the agent made of it, and why. */
	title: str(),
	priority: int(),
	reason: str(),
	/** The conversation as our reading wrote it (`Conversation`). */
	conversation: unknown(),
});

/** A conversation being saved (see `Saving`). */
export type Saving = Static<typeof Saving>;

const Taken = union([obj({ kind: oneOf("changed", "gone") }), obj({ kind: oneOf("taken"), saving: Saving })]);
const Changed = oneOf("done", "changed", "gone");
const Named = { talk: str(), version: str() };

/** The people who wait (see the file's head). */
export const TalksStore = needsPlugin.local("talks", {
	version: 1,
	params: {},
	members: {
		/** What the page shows. */
		talks: arr(Talk),
		places: arr(PlaceState),
		settings: NeedsSettings,
		/** The last check's time. */
		last: Time,
		/** Why no drafts come (`""`: they do), and the model it is about. */
		drafts: obj({ problem: str(), model: str() }),
		/** The newest drafting chat (`""`: none), and when it got the batch it works on (0: it has none). */
		round: obj({ session: str<SessionId>(), workingAt: Time }),
		/** A check is under way. */
		checking: bool(),
		/** The newest message known of every conversation of `places`, by its id there. */
		known: method(obj({ places: arr(str<PlaceId>()) }), arr(obj({ key: str(), version: str() }))),
		/** Conversations looked at that don't wait, as he spoke last: not read again until something newer is there. */
		passed: method(obj({ place: str<PlaceId>(), rows: arr(obj({ key: str(), version: str() })), now: Time })),
		/** The conversations to read again at a check: open ones and drafts to send. */
		open: method(obj({}), arr(obj({ talk: str(), place: str<PlaceId>(), account: str(), key: str() }))),
		/** A conversation as just read (`Conversation`): new, or with a newer message. */
		found: method(obj({ conversation: unknown(), now: Time })),
		/** He wrote to them, or it isn't there any more. */
		ended: method(obj({ talk: str(), now: Time })),
		/** He put it away there: if it comes back, it is new. */
		forget: method(obj({ talk: str() })),
		/** Takes what waits for a verdict as one batch; empty: nothing does. `now`: rejections younger than a minute wait. */
		ask: method(obj({ now: Time }), arr(Asked)),
		/** Whether something waits for a verdict. */
		waits: method(obj({ now: Time }), bool()),
		/** The agent's word on one of its batch. */
		decide: method(Verdict, oneOf("done", "changed", "gone")),
		/** Takes back a batch that was taken and never sent: a stop came in between. */
		giveBack: method(obj({})),
		/** The batch ended; `problem`: why it didn't work (`""`: it did). */
		answered: method(obj({ problem: str(), model: str() })),
		/** Asks for what got no verdict once more. */
		again: method(obj({})),
		redraft: method(obj({ ...Named, why: Why, now: Time }), Changed),
		/** Takes a conversation to save `text` (`""`: a task) for it. */
		take: method(obj({ ...Named, text: str() }), Taken),
		/** Every conversation a stop left being saved. */
		saving: method(obj({}), arr(Saving)),
		/** The saving ended: `saved` a draft he still sends, `done` handled, else `problem` shows and it is open again. */
		settle: method(
			obj({ talk: str(), kind: oneOf("saved", "done", "open"), problem: str(), link: opt(str()), now: Time }),
		),
		noReply: method(obj({ ...Named, now: Time }), Changed),
		snooze: method(obj({ ...Named, until: Time }), Changed),
		undo: method(obj(Named), Changed),
		one: method(obj(Named), union([obj({ conversation: unknown(), draft: str() }), nul()])),
		/** The tasks nobody added yet. */
		tasks: method(obj({}), arr(obj(Named))),
		place: method(PlaceState),
		checked: method(obj({ now: Time })),
		choose: method(NeedsSettings),
		started: method(obj({ session: str<SessionId>(), now: Time })),
		/** The drafting chat got a batch at `at`. */
		working: method(obj({ at: Time })),
		check: method(obj({ under: bool() })),
		/** Whether `session` is one that drafts, now or on an earlier day. */
		drafting: method(obj({ session: str<SessionId>() }), bool()),
		/** The drafting chats there are, the oldest first. */
		rounds: method(obj({}), arr(obj({ session: str<SessionId>(), at: Time, archived: bool() }))),
		roundGone: method(obj({ session: str<SessionId>(), archived: bool() })),
		/** Brings back what was snoozed until `now`; deletes the texts of what was handled before `old`. */
		tick: method(obj({ now: Time, old: Time })),
	},
});

/**
 * `open`: it waits. `saving`: something is being saved for it. `saved`: a draft he still sends. `left`: he said no reply,
 * and can take that back. `done`: answered or handled.
 */
type State = "open" | "saving" | "saved" | "left" | "done";

const Talks = needsPlugin.table("talks", {
	version: 1,
	columns: {
		talk: str(),
		place: str<PlaceId>(),
		account: str(),
		key: str(),
		who: str(),
		subject: str(),
		link: str(),
		to: json(arr(str()), { version: 1 }),
		cc: json(arr(str()), { version: 1 }),
		version: str(),
		messages: json(arr(obj({ id: str(), mine: bool(), who: str(), text: str(), at: int() })), { version: 1 }),
		bulk: bool(),
		/** The newest message's own id, the same in every mailbox it came to (`""`: a chat). */
		mailId: str(),
		/** For a group: the newest message that mentioned him (`""`: no group). */
		mention: str(),
		at: int<EpochMs>(),
		state: str<State>(),
		/** `""`: none yet. */
		verdict: str<"" | Verdict["verdict"]>(),
		important: bool(),
		reason: str(),
		draft: str(),
		title: str(),
		priority: int(),
		/** How often the agent was given this version. */
		asks: int(),
		/** It is in the batch under way. */
		asking: bool(),
		/** Why he wants another draft (`""`: he doesn't), and since when; `newer`: a reply they wrote to again. */
		why: str<"" | Again>(),
		whyAt: int<EpochMs>(),
		/** What is being saved. */
		text: str(),
		problem: str(),
		snoozedUntil: int<EpochMs>(),
		handledAt: int<EpochMs>(),
	},
	key: ["talk"],
	indexes: {
		state: ["state", "at"],
		place: ["place"],
		asking: ["asking"],
		mail: ["mailId"],
		snoozed: ["snoozedUntil"],
		handled: ["state", "handledAt"],
	},
});

/** Conversations that didn't wait when they were looked at, by their newest message then. */
const Passed = needsPlugin.table("passed", {
	version: 1,
	columns: { place: str<PlaceId>(), key: str(), version: str(), at: int<EpochMs>() },
	key: ["place", "key"],
	indexes: { at: ["at"] },
});

const Places = needsPlugin.table("places", {
	version: 1,
	columns: {
		place: str<PlaceId>(),
		kind: str<PlaceState["kind"]>(),
		why: str(),
		since: int<EpochMs>(),
		left: int(),
	},
	key: ["place"],
});

/** One row: what he chose and how the checks stand. */
const Desk = needsPlugin.table("desk", {
	version: 1,
	columns: {
		slot: str(),
		settings: json(NeedsSettings, { version: 1 }),
		last: int<EpochMs>(),
		problem: str(),
		model: str(),
		session: str<SessionId>(),
		/** When the agent got the batch it works on (0: it has none). */
		workingAt: int<EpochMs>(),
		checking: bool(),
	},
	key: ["slot"],
});

const Rounds = needsPlugin.table("rounds", {
	version: 1,
	columns: { session: str<SessionId>(), at: int<EpochMs>(), archived: bool() },
	key: ["session"],
	indexes: { at: ["at"] },
});

/** Drafts he rejected before there were lessons (0.3): nothing is added, and the last leaves 14 days after. */
const Reasons = needsPlugin.table("reasons", {
	version: 1,
	columns: { id: str(), at: int<EpochMs>(), text: str() },
	key: ["id"],
	indexes: { at: ["at"] },
});

const SLOT = "desk";
const FIRST_DESK = {
	slot: SLOT,
	settings: FIRST_SETTINGS,
	last: NEVER,
	problem: "",
	model: "",
	session: "" as SessionId,
	workingAt: NEVER,
	checking: false,
};

/** How long a skipped conversation stays on the page. */
const SKIPPED_MS = 3 * 24 * 60 * 60 * 1_000;
/** How long a conversation that didn't wait is remembered; mail older than 21 days isn't looked at. */
const PASSED_MS = 30 * 24 * 60 * 60 * 1_000;

/** How long rejections are gathered before the agent gets them. */
const GATHER_MS = 60_000;

/** Where a mail is answered from when it came to several of his mailboxes. */
const FIRST_MAILBOX: PlaceId = MAILBOXES[0];

const isMail = (place: string): boolean => (MAILBOXES as readonly string[]).includes(place);

/** A conversation's own id: the same for the same conversation, and nothing readable in the page's address. */
export const talkId = ({ account, key }: Pick<Address, "account" | "key">): string =>
	createHash("sha256").update(`${account}\n${key}`).digest("hex").slice(0, 20);

type Row = RowOf<ColumnsOf<typeof Talks>>;

/** When the first message came that he hasn't answered. */
function sinceOf(messages: Row["messages"]): EpochMs {
	const last = messages.findLastIndex(({ mine }) => mine);
	return (messages[last + 1]?.at ?? messages.at(-1)?.at ?? 0) as EpochMs;
}

function groupOf(row: Row): Talk["group"] {
	if (row.state === "left") return "skipped";
	if (row.state === "saved") return row.problem === "" ? "draft" : "wrong";
	switch (row.verdict) {
		case "reply":
			return row.important ? "important" : "simple";
		case "task":
			return "task";
		case "skip":
			return "skipped";
		case "":
			// One he rejected, or they wrote to again, waits where it stood for its new draft.
			if (row.why !== "") return row.important ? "important" : "simple";
			return isMail(row.place) ? "unsorted" : "new";
	}
}

const conversationOf = (row: Row): Conversation => ({
	place: row.place,
	account: row.account,
	key: row.key,
	who: row.who,
	subject: row.subject,
	link: row.link,
	to: row.to,
	cc: row.cc,
	version: row.version,
	messages: row.messages,
	bulk: row.bulk,
	mailId: row.mailId,
	mention: row.mention,
});

const savingOf = (row: Row): Saving => ({
	talk: row.talk,
	version: row.version,
	text: row.text,
	draft: row.draft,
	title: row.title,
	priority: row.priority,
	reason: row.reason,
	conversation: conversationOf(row),
});

/** Serves `TalksStore` on `host`. */
export function serveTalksStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TalksStore, (_params, self) => {
		const talks = self.table(Talks);
		const places = self.table(Places);
		const passed = self.table(Passed);
		const desk = self.table(Desk);
		const rounds = self.table(Rounds);
		const reasons = self.table(Reasons);

		// Index `state`.
		const inState = (state: State) =>
			query(Talks)
				.where((r) => eq(r.state, state))
				// The newest first: with more than fits, those who just wrote are there.
				.orderBy((r) => r.at, "desc");
		const listed = [
			self.query(talks, inState("open"), LISTED_MAX),
			self.query(talks, inState("saving"), LISTED_MAX),
			self.query(talks, inState("saved"), LISTED_MAX),
			self.query(talks, inState("left"), LISTED_MAX),
		] as const;
		const placeRows = self.query(
			places,
			query(Places).orderBy((r) => r.place),
			50,
		);
		const deskRow = self.query(
			desk,
			query(Desk).where((r) => eq(r.slot, SLOT)),
			1,
		);
		const deskNow = self.derive([deskRow], ([rows]) => rows[0] ?? FIRST_DESK);

		const onDesk = (change: Partial<typeof FIRST_DESK>, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => {
				tx.put(desk, { ...((await tx.get(desk, { slot: SLOT })) ?? FIRST_DESK), ...change });
				return null;
			}, ctx);
		/** Changes conversation `talk` of version `version` when `write` takes it. */
		const change = (
			{ talk, version }: { readonly talk: string; readonly version: string },
			ctx: Ctx<PiRoamPrincipal>,
			write: (tx: Tx, row: Row) => boolean,
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(talks, { talk });
				if (row === undefined) return "gone" as const;
				if (row.version !== version) return row.state === "open" ? ("changed" as const) : ("gone" as const);
				return write(tx, row) ? ("done" as const) : ("gone" as const);
			}, ctx);
		/** Every conversation of the batch under way, whatever he did with it meanwhile (index `asking`). */
		const askingRows = async (tx: Tx) =>
			(
				await tx.page(
					talks,
					query(Talks).where((r) => eq(r.asking, true)),
					LISTED_MAX,
				)
			).items;
		const openRows = async (tx: Tx) => (await tx.page(talks, inState("open"), LISTED_MAX)).items;
		/** Whether the agent is to say something of `row` in a batch at `now`. */
		const wants = (row: Row) =>
			row.verdict === "" && !row.asking && row.asks < ASKS_MAX && row.snoozedUntil === NEVER;
		/** Rejections wait for each other: a minute from the first. */
		const rejected = ({ why }: Row) => why !== "" && why !== "newer";
		const gathered = (rows: readonly Row[], now: number) => {
			const first = Math.min(...rows.filter(rejected).map(({ whyAt }) => whyAt));
			return now - first >= GATHER_MS;
		};
		const batch = (rows: readonly Row[], now: number) => {
			const all = rows.filter(wants);
			const together = gathered(all, now);
			return all.filter((row) => !rejected(row) || together).slice(0, BATCH_MAX);
		};

		return {
			talks: self.derive([...listed, deskNow] as const, ([open, saving, saved, left, { settings }]) =>
				[...open, ...saving, ...saved, ...left].flatMap((row): Talk[] => {
					// Of a place he switched off nothing shows; it is there again when he switches it on.
					if (row.snoozedUntil !== NEVER || settings.off.includes(row.place)) return [];
					return [
						{
							talk: row.talk,
							place: row.place,
							who: row.who,
							subject: row.subject,
							link: row.link,
							to: row.to,
							cc: row.cc,
							version: row.version,
							since: sinceOf(row.messages),
							messages: row.messages.map(({ mine, who, text, at }) => ({ mine, who, text, at })),
							group: groupOf(row),
							left: row.state === "left",
							reason: row.reason,
							// After a save that failed, his own words: never the older draft in their place.
							draft: row.state !== "saved" && row.problem !== "" && row.text !== "" ? row.text : row.draft,
							task: { title: row.title, priority: row.priority },
							writing: row.verdict === "" && (row.asking || row.asks < ASKS_MAX),
							saving: row.state === "saving",
							problem: row.problem,
						},
					];
				}),
			),
			places: self.derive([placeRows], ([rows]) => rows.map((row): PlaceState => ({ ...row }))),
			settings: self.derive([deskNow], ([row]) => row.settings),
			last: self.derive([deskNow], ([row]) => row.last),
			drafts: self.derive([deskNow], ([{ problem, model }]) => ({ problem, model })),
			round: self.derive([deskNow], ([{ session, workingAt }]) => ({ session, workingAt })),
			checking: self.derive([deskNow], ([row]) => row.checking),
			known: ({ places: of }, ctx) =>
				self.tx(async (tx) => {
					const all: { key: string; version: string }[] = [];
					// Index `place`.
					for (const place of of)
						for await (const { key, version } of tx.rows(
							talks,
							query(Talks).where((r) => eq(r.place, place)),
						))
							all.push({ key, version });
					// The key's prefix. After those above: one that waits is known by what is on the page.
					const shown = new Set(all.map(({ key }) => key));
					for (const place of of)
						for await (const { key, version } of tx.rows(
							passed,
							query(Passed).where((r) => eq(r.place, place)),
						))
							if (!shown.has(key)) all.push({ key, version });
					return all;
				}, ctx),
			passed: ({ place, rows, now }, ctx) =>
				self.tx((tx) => {
					for (const { key, version } of rows) tx.put(passed, { place, key, version, at: now });
					return null;
				}, ctx),
			open: (_args, ctx) =>
				self.tx(async (tx) => {
					// A skipped one is only looked at again when something newer comes.
					const rows = [
						...(await openRows(tx)).filter(({ verdict }) => verdict !== "skip"),
						...(await tx.page(talks, inState("saved"), LISTED_MAX)).items,
					];
					return rows.map(({ talk, place, account, key }) => ({ talk, place, account, key }));
				}, ctx),
			found: ({ conversation, now }, ctx) =>
				self.tx(async (tx) => {
					// Written by our own reading alone (`places/`).
					const read = conversation as Conversation;
					const talk = talkId(read);
					const old = await tx.get(talks, { talk });
					// The same message again: what was said and done stands. One being saved settles itself first.
					if (old !== undefined && (old.version === read.version || old.state === "saving")) return null;
					if (old !== undefined && old.mention !== "" && (read.mention === "" || old.mention === read.mention)) {
						// A group that went on without him: what was said of it and done with it stands.
						const said = read.messages.map((message) => ({ ...message }));
						tx.update(
							talks,
							{ talk },
							{ version: read.version, messages: old.messages.length === 0 ? [] : said },
						);
						return null;
					}
					if (read.mailId !== "" && old === undefined) {
						// Index `mail`: the same mail in another of his mailboxes is there already. What is on the page stays, but for
						// one nobody worked on yet when this is the mailbox his work goes through.
						const same = await tx.page(
							talks,
							query(Talks).where((r) => eq(r.mailId, read.mailId)),
							10,
						);
						const twin = same.items.find((row) => row.state !== "done");
						if (twin !== undefined) {
							const better =
								read.place === FIRST_MAILBOX && twin.state === "open" && twin.snoozedUntil === NEVER;
							const left = better ? twin : read;
							tx.put(passed, { place: left.place, key: left.key, version: left.version, at: now });
							if (!better) return null;
							tx.delete(talks, { talk: twin.talk });
						}
					}
					const again = old !== undefined && (old.verdict === "reply" || old.why !== "");
					tx.put(talks, {
						talk,
						place: read.place,
						account: read.account,
						key: read.key,
						who: read.who,
						subject: read.subject,
						link: read.link,
						to: [...read.to],
						cc: [...read.cc],
						version: read.version,
						messages: read.messages.map((message) => ({ ...message })),
						bulk: read.bulk,
						mailId: read.mailId,
						mention: read.mention,
						at: (read.messages.at(-1)?.at ?? now) as EpochMs,
						state: "open",
						verdict: "",
						// They wrote again: it stays among the replies, and never drops out of his sight.
						important: again && old.important,
						reason: "",
						draft: "",
						title: "",
						priority: 2,
						asks: 0,
						asking: false,
						why: again ? "newer" : "",
						whyAt: NEVER,
						text: "",
						problem: "",
						snoozedUntil: NEVER,
						handledAt: NEVER,
					});
					return null;
				}, ctx),
			ended: ({ talk, now }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(talks, { talk });
					if (row !== undefined && row.state !== "saving")
						tx.update(talks, { talk }, { state: "done", handledAt: now, snoozedUntil: NEVER });
					return null;
				}, ctx),
			forget: ({ talk }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(talks, { talk });
					if (row !== undefined && row.state !== "saving") tx.delete(talks, { talk });
					return null;
				}, ctx),
			ask: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const given = batch(await openRows(tx), now);
					for (const { talk, asks } of given) tx.update(talks, { talk }, { asking: true, asks: asks + 1 });
					return given.map(
						(row): Asked => ({
							talk: row.talk,
							version: row.version,
							place: row.place,
							who: row.who,
							subject: row.subject,
							bulk: row.bulk,
							messages: row.messages.map(({ mine, who, text, at }) => ({ mine, who, text, at })),
							again: row.why === "" || row.why === "newer" ? null : { why: row.why, draft: row.draft },
						}),
					);
				}, ctx),
			waits: ({ now }, ctx) => self.tx(async (tx) => batch(await openRows(tx), now).length > 0, ctx),
			decide: ({ item, version, verdict, important, reason, draft, title, priority }, ctx) =>
				change({ talk: item, version }, ctx, (tx, row) => {
					// Only what it was given, once: what he did meanwhile stands.
					if (row.state !== "open" || !row.asking) return false;
					const said = rejected(row) ? "reply" : verdict;
					tx.update(
						talks,
						{ talk: item },
						{
							verdict: said,
							important: important || row.important || row.why === "wanted",
							reason,
							draft: said === "reply" ? draft : "",
							title: said === "task" ? title || row.subject : "",
							priority,
							asking: false,
							why: "",
							whyAt: NEVER,
							// When it was skipped: it leaves a few days later.
							handledAt: said === "skip" ? (clock() as EpochMs) : NEVER,
						},
					);
					return true;
				}),
			giveBack: (_args, ctx) =>
				self.tx(async (tx) => {
					for (const { talk, asks } of await askingRows(tx))
						tx.update(talks, { talk }, { asking: false, asks: Math.max(0, asks - 1) });
					return null;
				}, ctx),
			answered: ({ problem, model }, ctx) =>
				self.tx(async (tx) => {
					// After trouble nothing is asked again by itself: he sees it and says when.
					for (const { talk } of await askingRows(tx))
						tx.update(talks, { talk }, { asking: false, ...(problem === "" ? {} : { asks: ASKS_MAX }) });
					tx.put(desk, {
						...((await tx.get(desk, { slot: SLOT })) ?? FIRST_DESK),
						problem,
						model,
						workingAt: NEVER,
					});
					return null;
				}, ctx),
			again: (_args, ctx) =>
				self.tx(async (tx) => {
					for (const { talk, verdict } of await openRows(tx))
						if (verdict === "") tx.update(talks, { talk }, { asks: 0, asking: false });
					tx.put(desk, { ...((await tx.get(desk, { slot: SLOT })) ?? FIRST_DESK), problem: "" });
					return null;
				}, ctx),
			redraft: ({ talk, version, why, now }, ctx) =>
				change({ talk, version }, ctx, (tx, row) => {
					// One he left he may want after all.
					if (row.state !== "open" && !(row.state === "left" && why === "wanted")) return false;
					tx.update(
						talks,
						{ talk },
						{
							state: "open",
							verdict: "",
							why,
							whyAt: now,
							asks: 0,
							asking: false,
							important: row.important || why === "wanted",
							handledAt: NEVER,
							problem: "",
							text: "",
						},
					);
					return true;
				}),
			take: ({ talk, version, text }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(talks, { talk });
					if (row === undefined || row.state !== "open") return { kind: "gone" as const };
					if (row.version !== version) return { kind: "changed" as const };
					tx.update(talks, { talk }, { state: "saving", text, problem: "" });
					return { kind: "taken" as const, saving: savingOf({ ...row, text }) };
				}, ctx),
			saving: (_args, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(talks, inState("saving"), LISTED_MAX);
					return items.map(savingOf);
				}, ctx),
			settle: ({ talk, kind, problem, link, now }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(talks, { talk });
					if (row === undefined || row.state !== "saving") return null;
					if (kind === "open") tx.update(talks, { talk }, { state: "open", problem });
					else
						tx.update(
							talks,
							{ talk },
							{
								state: kind,
								problem,
								handledAt: now,
								...(link === undefined ? {} : { link }),
								...(kind === "saved" ? { draft: row.text } : {}),
							},
						);
					return null;
				}, ctx),
			noReply: ({ talk, version, now }, ctx) =>
				change({ talk, version }, ctx, (tx, row) => {
					if (row.state !== "open" && row.state !== "saved") return false;
					// A draft he sent or threw away is over; an open one he can take back.
					tx.update(talks, { talk }, { state: row.state === "saved" ? "done" : "left", handledAt: now });
					return true;
				}),
			snooze: ({ talk, version, until }, ctx) =>
				change({ talk, version }, ctx, (tx, row) => {
					if (row.state !== "open") return false;
					tx.update(talks, { talk }, { snoozedUntil: until });
					return true;
				}),
			undo: ({ talk, version }, ctx) =>
				change({ talk, version }, ctx, (tx, row) => {
					if (row.state !== "left" && row.state !== "open") return false;
					tx.update(talks, { talk }, { state: "open", snoozedUntil: NEVER, handledAt: NEVER });
					return true;
				}),
			one: ({ talk, version }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(talks, { talk });
					return row === undefined || row.version !== version
						? null
						: { conversation: conversationOf(row), draft: row.draft };
				}, ctx),
			tasks: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(await openRows(tx))
							.filter((row) => row.verdict === "task" && row.problem === "" && row.snoozedUntil === NEVER)
							.map(({ talk, version }) => ({ talk, version })),
					ctx,
				),
			place: (state, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(places, { place: state.place });
					const same = old !== undefined && old.kind === state.kind && old.since !== NEVER;
					tx.put(places, { ...state, since: same && state.since !== NEVER ? old.since : state.since });
					return null;
				}, ctx),
			checked: ({ now }, ctx) => onDesk({ last: now, checking: false }, ctx),
			choose: (settings, ctx) => onDesk({ settings }, ctx),
			started: ({ session, now }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rounds, { session, at: now, archived: false });
					tx.put(desk, { ...((await tx.get(desk, { slot: SLOT })) ?? FIRST_DESK), session });
					return null;
				}, ctx),
			working: ({ at }, ctx) => onDesk({ workingAt: at }, ctx),
			check: ({ under }, ctx) => onDesk({ checking: under }, ctx),
			drafting: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(rounds, { session })) !== undefined, ctx),
			rounds: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `at`: at most 14 days of them.
					const { items } = await tx.page(
						rounds,
						query(Rounds).orderBy((r) => r.at, "asc"),
						1_000,
					);
					return items.map(({ session, at, archived }) => ({ session, at, archived }));
				}, ctx),
			roundGone: ({ session, archived }, ctx) =>
				self.tx((tx) => {
					if (archived) tx.update(rounds, { session }, { archived });
					else tx.delete(rounds, { session });
					return null;
				}, ctx),
			tick: ({ now, old }, ctx) =>
				self.tx(async (tx) => {
					// Index `snoozed`.
					const due = await tx.page(
						talks,
						query(Talks).where((r) => and(gt(r.snoozedUntil, NEVER), lte(r.snoozedUntil, now))),
						LISTED_MAX,
					);
					for (const { talk } of due.items) tx.update(talks, { talk }, { snoozedUntil: NEVER });
					// What was skipped leaves after a few days: he had the time to bring it back.
					for (const { talk, verdict, handledAt } of await openRows(tx))
						if (verdict === "skip" && handledAt !== NEVER && handledAt <= now - SKIPPED_MS)
							tx.update(talks, { talk }, { state: "done", handledAt: now });
					// So does what he left himself; its texts stay for the days the others have.
					const mine = await tx.page(talks, inState("left"), LISTED_MAX);
					for (const { talk, handledAt } of mine.items)
						if (handledAt <= now - SKIPPED_MS) tx.update(talks, { talk }, { state: "done" });
					// Index `at`.
					const looked = await tx.page(
						passed,
						query(Passed).where((r) => lte(r.at, (now - PASSED_MS) as EpochMs)),
						LISTED_MAX,
					);
					for (const { place, key } of looked.items) tx.delete(passed, { place, key });
					// Index `handled`; a purged line has no time any more, so it is found once.
					const handled = await tx.page(
						talks,
						query(Talks).where((r) =>
							and(inArray(r.state, ["done", "left"]), gt(r.handledAt, NEVER), lte(r.handledAt, old)),
						),
						LISTED_MAX,
					);
					for (const { talk } of handled.items)
						tx.update(
							talks,
							{ talk },
							{
								state: "done",
								who: "",
								subject: "",
								to: [],
								cc: [],
								messages: [],
								reason: "",
								draft: "",
								title: "",
								text: "",
								handledAt: NEVER,
							},
						);
					const said = await tx.page(
						reasons,
						query(Reasons).where((r) => and(lte(r.at, old), ne(r.id, ""))),
						LISTED_MAX,
					);
					for (const { id } of said.items) tx.delete(reasons, { id });
					return null;
				}, ctx),
		};
	});
}
