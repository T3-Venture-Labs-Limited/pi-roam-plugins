// What the plugin's own facets share: the owner's object, the only way to the journal; and what a guide chat's own worker
// tells and asks.

import {
	arr,
	bool,
	type EpochMs,
	int,
	lit,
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
import type { Kept as NoteKept } from "./note.ts";
import { journalPlugin } from "./plugin.ts";

const Day = str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
export const Slot = oneOf("morning", "evening");
const Kept = oneOf("", "yes", "partly", "no");
const Said = oneOf("yes", "partly", "no");
/** The longest text of one field. */
const TEXT_MAX = 20_000;
const Words = str({ max: TEXT_MAX });
const Line = str({ max: 500 });

/** What he filled in at a check-in and hasn't finished: kept on the server, so another device goes on with it. */
export const Typed = obj({
	/** The step he is at. */
	step: str({ max: 40 }),
	/** Just the promise. */
	short: bool(),
	body: str({ max: 40 }),
	mind: str({ max: 40 }),
	/** His answer to the question. */
	answer: Words,
	when: Line,
	what: Line,
	/** The evening's line about the day. */
	line: Words,
	/** He did the evening's exercise. */
	exercise: bool(),
});

/** What he filled in (see `Typed`). */
export type Typed = Static<typeof Typed>;

export const NOTHING_TYPED: Typed = {
	step: "",
	short: false,
	body: "",
	mind: "",
	answer: "",
	when: "",
	what: "",
	line: "",
	exercise: false,
};

/** The answer after writing. `none`: there won't be one; `failed`: it didn't come. */
export const Answer = obj({
	state: oneOf("none", "writing", "ready", "failed"),
	text: str(),
	kept: bool(),
	seen: bool(),
});

/** The answer after writing (see `Answer`). */
export type Answer = Static<typeof Answer>;

const SlotState = obj({
	/** It is in his note, by the journal or by anyone before it. */
	done: bool(),
	/** `null`: he typed nothing yet. */
	typed: union([Typed, nul()]),
	/** Counts what was typed and finished: a page that knows an older one is told, and never overwrites. */
	version: int(),
	answer: Answer,
});

const Story = obj({ id: str(), title: str(), source: str(), link: str(), text: str() });
const Exercise = obj({ id: str(), title: str(), source: str(), link: str(), text: str(), minutes: int() });

const Promised = obj({ day: str(), text: str(), kept: Kept, block: str() });

/** One promise and how it went. */
export type Promised = Static<typeof Promised>;

/** The day at hand, as the page shows it. */
export const Today = obj({
	day: str(),
	/** The check-in the clock is at. */
	slot: Slot,
	weekend: bool(),
	habits: arr(obj({ name: str(), done: bool() })),
	/** Today's promise; its text is `""` when there is none. */
	promise: Promised,
	/** The newest promise of the three days before that nobody asked about; `null`: none. */
	open: union([Promised, nul()]),
	morning: SlotState,
	evening: SlotState,
	/** One line to begin with (`""`: the page has its own). */
	opening: str(),
	/** `null`: the list has none to offer. */
	story: union([Story, nul()]),
	/** Why this story (`""`: nobody said). */
	why: str(),
	question: str(),
	exercise: union([Exercise, nul()]),
	/** Sunday's look back (`""`: none). */
	look: str(),
	/** An answer to an earlier day that he hasn't seen yet; `null`: none. */
	said: union([obj({ day: str(), slot: Slot, text: str() }), nul()]),
	/** Why the notes can't be read (`""`: they can). */
	problem: str(),
	/** The reminders' times. */
	times: obj({ morning: str(), evening: str() }),
});

/** The day at hand (see `Today`). */
export type Today = Static<typeof Today>;

/** Something his notes show, counted. Never a cause. */
export const Pattern = union([
	/** Two habits that go together: `b` on `both` of the `withA` days with `a`, and on `other` of the `without` others. */
	obj({ kind: lit("pair"), a: str(), b: str(), both: int(), withA: int(), other: int(), without: int() }),
	/** A habit ticked on `done` of `of` written days. */
	obj({ kind: lit("rare"), habit: str(), done: int(), of: int() }),
	/** How his promises went. */
	obj({ kind: lit("promises"), yes: int(), partly: int(), no: int() }),
	/** What got in the way most, `times` of `of` times. */
	obj({ kind: lit("block"), block: str(), times: int(), of: int() }),
]);

/** Something his notes show (see `Pattern`). */
export type Pattern = Static<typeof Pattern>;

/** The last 30 days, his promises, and what his notes show. */
export const Board = obj({
	habits: arr(str()),
	/** The oldest first; the last one is today. `done` follows `habits`. */
	days: arr(obj({ day: str(), written: bool(), done: arr(bool()) })),
	/** The newest first. */
	promises: arr(Promised),
	patterns: arr(Pattern),
	/** How many written days the patterns count. */
	counted: int(),
});

/** The Board (see `Board`). */
export type Board = Static<typeof Board>;

const Time = str({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" });

/** What he chose. */
export const Settings = obj({
	times: obj({ morning: Time, evening: Time }),
	/** Whether the laptop shows notifications. */
	remind: bool(),
	/** Whether a chat reads his notes to prepare the day and to answer. */
	guide: bool(),
	/** What prepares and answers; `null`: Sonnet 5.6 of his Anthropic account. */
	model: union([ModelChoice, nul()]),
});

/** What he chose (see `Settings`). */
export type Settings = Static<typeof Settings>;

/** What became of a press. */
export const Outcome = obj({ kind: oneOf("done", "failed"), why: str() });

/** What became of a press (see `Outcome`). */
export type Outcome = Static<typeof Outcome>;

/** What became of something typed. `changed`: another page was first; `typed` and `version` are what is there now. */
export const TypedOutcome = obj({
	kind: oneOf("done", "failed", "changed"),
	why: str(),
	version: int(),
	typed: union([Typed, nul()]),
});

/** What became of something typed (see `TypedOutcome`). */
export type TypedOutcome = Static<typeof TypedOutcome>;

/** Whether he filled in anything. */
export const hasTyped = (typed: Typed): boolean =>
	[typed.body, typed.mind, typed.answer, typed.what, typed.line].some((text) => text.trim() !== "") || typed.exercise;

/** The journal, for the owner alone. */
export const OwnJournal = journalPlugin.remote("own", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		today: Today,
		/** The newest earlier day with a check-in he began and didn't finish; `null`: none. */
		before: union([Today, nul()]),
		board: Board,
		/** The check-in whose time has come and that isn't done (`""`: none): the mark in the sidebar. */
		due: oneOf("", "morning", "evening"),
		settings: Settings,
		/** What is wrong with the lists or the guide, for the settings (`""`: nothing). */
		trouble: obj({ lists: str(), guide: str() }),
	},
	methods: {
		/** Keeps what he typed. */
		typed: method(obj({ day: Day, slot: Slot, typed: Typed, from: int() }), TypedOutcome),
		/** He doesn't go on with an unfinished check-in: it isn't offered again. */
		leave: method(obj({ day: Day, slot: Slot })),
		/** He has seen the answer. */
		seen: method(obj({ day: Day, slot: Slot })),
		/** Ticks a habit in the note of `day`. */
		habit: method(obj({ day: Day, name: str({ min: 1, max: 200 }), done: bool() }), Outcome),
		/** How the promise of `day` went. */
		kept: method(obj({ day: Day, kept: Said, block: str({ max: 200 }) }), Outcome),
		/** Writes a check-in into the note of its day; what the journal wrote there before is replaced. */
		finish: method(obj({ day: Day, slot: Slot, typed: Typed, from: int() }), TypedOutcome),
		/** Another story; `never`: the one that shows isn't offered again. */
		another: method(obj({ never: bool() })),
		/** Puts the answer into the note. */
		keepAnswer: method(obj({ day: Day, slot: Slot }), Outcome),
		choose: method(Settings),
		/** Has the day prepared again after it failed. */
		again: method(obj({})),
	},
});

/** A guide chat's only tools, called as they are. */
export const PLAN = "journal_plan";
export const ANSWER = "journal_answer";
export const LOOK = "journal_look";

/** What a guide chat says of a day. */
export const Plan = obj({
	/** The id of a story in the list. */
	story: str({ min: 1, max: 60 }),
	why: str({ max: 400 }),
	/** The days of the notes that `why` and `opening` speak of. */
	days: arr(Day, { max: 10 }),
	question: str({ min: 1, max: 300 }),
	/** The id of an exercise in the list. */
	exercise: str({ min: 1, max: 60 }),
	opening: str({ max: 300 }),
});

/** What a guide chat says of a day (see `Plan`). */
export type Plan = Static<typeof Plan>;

/** What a guide chat writes for him, with the days of the notes it speaks of. */
export const Written = obj({ text: str({ min: 1, max: 900 }), days: arr(Day, { max: 10 }) });

/** What a guide chat writes for him (see `Written`). */
export type Written = Static<typeof Written>;

/** What a guide chat's own worker tells: its session is the worker's, never an argument. */
export const GuideChat = journalPlugin.remote("guide-chat", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The agent's turn ended; `problem`: why it gave nothing (`""`: it did). */
		ended: method(obj({ problem: str() })),
		plan: method(Plan),
		/** The answer to a check-in. */
		answer: method(Written),
		/** Sunday's look back. */
		look: method(Written),
	},
});

/** How a guide chat stands, asked by the server when its end was never told. */
export const GuideNow = journalPlugin.remote("guide-now", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({}), obj({ working: bool(), problem: str() })) },
});

/** Epoch ms as the stores keep it. */
export const Time0 = int<EpochMs>({ min: 0 });

// The note's words and the wire's are the same.
const _same: (kept: Static<typeof Kept>) => NoteKept = (kept) => kept;
void _same;
