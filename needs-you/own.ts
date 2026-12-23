// What the plugin's own facets share: the owner's object of an Inbox, the only way to what waits; the drafting chat's
// object, which its own worker alone reaches; and the server's question to that chat how it stands.

import {
	arr,
	bool,
	type EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { LESSON_MAX, Learning, Lesson, NewLesson, Where } from "./lessons/forms.ts";
import { PLACES, type PlaceId } from "./places/types.ts";
import { needsPlugin } from "./plugin.ts";
import { SIDES } from "./sides.ts";

const Time = int<EpochMs>({ min: 0 });

/** How long an item can be snoozed. */
export const Snooze = oneOf("3-hours", "tomorrow", "monday");

/**
 * What became of a click: done, or why not. `changed`: something newer is there. `gone`: it left the list. For a draft
 * also `answered`: he wrote to them since; `occupied`: another draft is there; `wrong`: it stands in the wrong place.
 */
export const Outcome = obj({
	kind: oneOf("done", "changed", "gone", "failed", "answered", "occupied", "wrong"),
	why: str(),
});

/** What became of a click (see `Outcome`). */
export type Outcome = Static<typeof Outcome>;

/** One message of a conversation. */
export const TalkMessage = obj({ mine: bool(), who: str(), text: str(), at: int({ min: 0 }) });

/**
 * Where the page shows a conversation. `new`: a chat without a verdict; `unsorted`: a mail without one, not counted;
 * `important` and `simple`: replies; `task`: a mail that asks for an action; `skipped`; `draft`: saved, he still sends
 * it; `wrong`: a draft was made, but not as it should be: he puts it right there.
 */
const Group = oneOf("new", "unsorted", "important", "simple", "task", "skipped", "draft", "wrong");

/** A conversation with someone who waits for him, whole. */
export const Talk = obj({
	talk: str(),
	place: str<PlaceId>(),
	who: str(),
	subject: str(),
	/** Its page in Gmail; `""`: Beeper, which has none. */
	link: str(),
	to: arr(str()),
	cc: arr(str()),
	version: str(),
	/** When the first message he hasn't answered came. */
	since: Time,
	messages: arr(TalkMessage),
	group: Group,
	/** He said no reply himself: it is with the skipped ones for a few days. */
	left: bool(),
	/** Why it is important, a task or skipped, in the agent's words. */
	reason: str(),
	/** The suggested reply; for a saved one, what was saved. */
	draft: str(),
	task: obj({ title: str(), priority: int() }),
	/** A draft is being written, or will be with the next batch. */
	writing: bool(),
	/** Something is being saved for it now. */
	saving: bool(),
	/** Why the last save didn't work. */
	problem: str(),
});

/** A conversation (see `Talk`). */
export type Talk = Static<typeof Talk>;

/** How a place did at its last check. */
export const PlaceState = obj({
	place: str<PlaceId>(),
	/** `skipped`: it is connected with an account that must not be read. */
	kind: oneOf("ok", "closed", "sign-in", "failed", "skipped"),
	why: str(),
	/** Since when it has this trouble (0: none). */
	since: Time,
	/** How many conversations the last check left for the next. */
	left: int({ min: 0 }),
});

/** How a place did (see `PlaceState`). */
export type PlaceState = Static<typeof PlaceState>;

/** What he chose. */
export const NeedsSettings = obj({
	/** The check times, `11:00`, by the laptop's clock. */
	times: arr(str({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }), { max: 24 }),
	/** The places that are off. */
	off: arr(oneOf(...PLACES)),
	/** What writes the drafts; `null`: Sonnet 5.6 of his Anthropic account. */
	model: union([ModelChoice, nul()]),
	/** Mail that asks for an action becomes a Todoist task without asking. */
	autoTasks: bool(),
});

/** What he chose (see `NeedsSettings`). */
export type NeedsSettings = Static<typeof NeedsSettings>;

/** How the checks stand. */
export const Checks = obj({
	/** The last check's time (0: none yet). */
	last: Time,
	/** The next one's (0: no times are set). */
	next: Time,
	checking: bool(),
	places: arr(PlaceState),
	/** Why no drafts come (`""`: they do), and the model it is about. */
	drafts: obj({ problem: str(), model: str() }),
});

/** How the checks stand (see `Checks`). */
export type Checks = Static<typeof Checks>;

const NamedTalk = { talk: str({ min: 1, max: 200 }), version: str({ min: 1, max: 1_000 }) };

/** The most he can say at Reject. */
export const WORDS_MAX = 2_000;

/** The longest reply he can save. */
export const REPLY_MAX = 20_000;

/** One line of a list: no message in it but the line itself, so hundreds stay light. */
export const Row = obj({
	talk: str(),
	/** Changes with anything `Talk` says of it: what the page has of it is then read again. */
	mark: str(),
	place: str<PlaceId>(),
	who: str(),
	/** A mail's subject, a chat's newest words, a task, or why it was skipped. */
	line: str({ max: 200 }),
	/** When its newest message came. */
	at: Time,
	group: Group,
	/** He said no reply himself. */
	left: bool(),
	/** A reply is being written. */
	writing: bool(),
	/** Something is being saved for it now. */
	saving: bool(),
});

/** One line of a list (see `Row`). */
export type Row = Static<typeof Row>;

/** An Inbox, for the owner alone. Each list is sent only to a page that shows it. */
export const OwnInbox = needsPlugin.remote("inbox", {
	version: 2,
	params: { side: oneOf(...SIDES) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** Who waits for a reply: the important ones first, the newest first in each. */
		reply: arr(Row),
		/** Mail that asks for an action. */
		todo: arr(Row),
		skipped: arr(Row),
		/** Mail nobody judged yet. */
		unsorted: arr(Row),
		/** Drafts he still sends. */
		drafts: arr(Row),
		counts: obj({ reply: int(), todo: int(), unsorted: int(), drafts: int() }),
		checks: Checks,
		settings: NeedsSettings,
		/** What it learned from him, the newest first. */
		lessons: arr(Lesson),
		learning: Learning,
	},
	methods: {
		/** One conversation with its messages; `null`: it isn't on the page any more. */
		read: method(obj({ talk: str({ min: 1, max: 200 }) }), union([obj({ mark: str(), talk: Talk }), nul()])),
		/** Looks for messages now, for both Inboxes; answers once it looked. */
		check: method(obj({})),
		/** Saves a reply as a draft. Nothing is ever sent. */
		save: method(obj({ ...NamedTalk, text: str({ min: 1, max: REPLY_MAX, pattern: "\\S" }) }), Outcome),
		/** He leaves it: nothing until a new message. */
		noReply: method(obj(NamedTalk), Outcome),
		later: method(obj({ ...NamedTalk, until: Snooze }), Outcome),
		/** Takes back the last No reply or Later on it. */
		undo: method(obj(NamedTalk), Outcome),
		/** A new draft: `words` is what should be different, in his own words (`""` but for that reason). */
		redraft: method(
			obj({ ...NamedTalk, why: oneOf("tone", "long", "words", "wanted"), words: str({ max: WORDS_MAX }) }),
			Outcome,
		),
		/** Opens a chat in Beeper on the laptop. */
		open: method(obj(NamedTalk), Outcome),
		addTask: method(obj(NamedTalk), Outcome),
		/** Asks for the drafts that didn't come once more. */
		draftAgain: method(obj({})),
		/** Keeps a lesson he wrote or changed (`id` `""`: a new one); `refused`: why not. */
		keepLesson: method(
			obj({ id: str({ max: 60 }), text: str({ min: 1, max: LESSON_MAX, pattern: "\\S" }), where: Where }),
			obj({ refused: str() }),
		),
		/** Takes a lesson out for good; `gone` false: takes that back. */
		removeLesson: method(obj({ id: str({ min: 1, max: 60 }), gone: bool() }), obj({ refused: str() })),
		/** Both Inboxes have the same settings. */
		choose: method(NeedsSettings),
	},
});

/** What the drafting agent says of one conversation. */
export const Verdict = obj({
	item: str({ min: 1, max: 200 }),
	version: str({ min: 1, max: 1_000 }),
	verdict: oneOf("reply", "task", "skip"),
	important: bool(),
	reason: str({ max: 500 }),
	draft: str({ max: REPLY_MAX }),
	title: str({ max: 300 }),
	priority: int({ min: 1, max: 4 }),
});

/** What the drafting agent says of one conversation (see `Verdict`). */
export type Verdict = Static<typeof Verdict>;

/** What the own worker of a chat that drafts or learns tells and asks: its session is the worker's, never an argument. */
export const DraftingChat = needsPlugin.remote("chat", {
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The agent's turn ended; `problem`: why it gave no answer (`""`: it did). */
		ended: method(obj({ problem: str() })),
		/** Its word on a conversation it was given; any other chat, and any other conversation, is refused. */
		decide: method(Verdict),
		/** A lesson of the chat that looks for them; `refused`: why not, for the agent to put right. */
		lesson: method(NewLesson, obj({ refused: str() })),
	},
});

/** How a drafting chat stands, asked by the server when its end was never told. */
export const DraftingNow = needsPlugin.remote("now", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({}), obj({ working: bool(), problem: str() })) },
});
