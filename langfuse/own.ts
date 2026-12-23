// What the plugin's own facets share: what a chat's worker hands over, and the owner's objects of the page.

import {
	arr,
	bool,
	type EpochMs,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { langfusePlugin } from "./plugin.ts";

const Time = int<EpochMs>({ min: 0 });
const Trace = str({ min: 32, max: 32, pattern: "^[0-9a-f]+$" });
const Conversation = str({ min: 1, max: 40 });
const Count = int({ min: 0 });
const Amount = num({ min: 0 });

export const STARTERS = ["person", "helper", "agent", "plugin", "unknown"] as const;
export const ENDINGS = ["answered", "failed", "stopped"] as const;

/** The reasons behind a 👎, and the kinds of correction Jev picks from. */
export const REASONS = [
	"wrong",
	"misunderstood",
	"rule",
	"not-done",
	"too-much",
	"needless",
	"unclear",
	"slow",
] as const;
export type Reason = (typeof REASONS)[number];

export const ModelPart = obj({
	model: str({ max: 200 }),
	replies: Count,
	cost: Amount,
	input: Count,
	cached: Count,
	kept: Count,
	output: Count,
	timedTokens: Count,
	timedMs: Amount,
	firstMs: arr(Amount),
});

/** A run's numbers and what they are of, without a word of it. */
export const RunNumbers = obj({
	trace: Trace,
	conversation: Conversation,
	first: Count,
	last: Count,
	by: oneOf(...STARTERS),
	who: str({ max: 200 }),
	parent: str({ max: 32 }),
	startedAt: Time,
	endedAt: Time,
	ending: oneOf(...ENDINGS),
	/** When its final answer began and that answer's key (`answer-key.ts`); 0 and `""` without one. */
	answerAt: Time,
	answerKey: str({ max: 20 }),
	models: arr(ModelPart),
	cost: Amount,
	upkeep: Amount,
	waitMs: union([Amount, nul()]),
	calls: Count,
	errors: arr(obj({ tool: str({ max: 200 }), count: Count })),
	stuck: str({ max: 200 }),
	unchecked: bool(),
	saysDone: bool(),
	during: Count,
	imported: bool(),
});
export type RunNumbers = Static<typeof RunNumbers>;

/** How he took an answer, for Jev: masked and short (`record.ts`). */
export const ReplyText = obj({ request: str({ max: 4_000 }), answer: str({ max: 6_000 }), next: str({ max: 2_000 }) });

/** The largest piece of a record a worker hands over at once. */
export const PIECE_MAX = 400_000;

/** A chat's runs, handed over by its own worker alone. */
export const RunFeed = langfusePlugin.remote("feed", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Where conversation `conversation` was left, and what a record says of its chat. */
		about: method(
			obj({ conversation: Conversation }),
			obj({
				/** Its last entry handed over, and the first of the run that ended there (0: none yet). */
				through: Count,
				from: Count,
				/** What its runs and their upkeep cost so far, and so far before the run that begins at `from`. */
				counted: Amount,
				before: Amount,
				on: bool(),
				/** When the plugin came here: runs before it are read from the past. */
				since: Time,
				chat: str(),
				project: str(),
			}),
		),
		/** The run of `conversation` at work at `at` (`""`: none known). */
		runAt: method(obj({ conversation: Conversation, at: Time }), str()),
		/** A piece of a record: spans in JSON. The same piece again replaces it. */
		put: method(
			obj({
				trace: Trace,
				part: str({ min: 1, max: 20, pattern: "^[a-z0-9]+$" }),
				body: str({ max: PIECE_MAX * 2 }),
			}),
		),
		/** The run is whole. `replyTo`: the run his message, which started this one, is about. */
		done: method(
			obj({
				run: RunNumbers,
				counted: Amount,
				before: Amount,
				replyTo: union([obj({ trace: Trace, text: ReplyText, at: Time }), nul()]),
			}),
		),
		/** Runs up to `through` stay unrecorded: it is switched off here, or nothing in them counts. */
		left: method(obj({ conversation: Conversation, through: Count, from: Count, counted: Amount })),
		/** Everything there is of the chat is handed over. */
		settled: method(obj({})),
	},
});

/** A rating: 👍, 👎 or none, with why. */
export const Rating = obj({
	thumb: oneOf("up", "down", "none"),
	reasons: arr(oneOf(...REASONS), { max: REASONS.length }),
	note: str({ max: 1_000 }),
});
export type Rating = Static<typeof Rating>;

const Part = obj({ model: str(), replies: Count, cost: Amount });

/** What shows under an answer. */
export const AnswerFigures = obj({
	trace: str(),
	waitMs: union([Amount, nul()]),
	/** Tokens a second; 0: not known. */
	speed: Amount,
	/** With its helpers. */
	cost: Amount,
	parts: arr(Part),
	helpers: obj({ runs: Count, cost: Amount }),
	calls: Count,
	failed: Count,
	tookMs: Amount,
	rating: Rating,
});
export type AnswerFigures = Static<typeof AnswerFigures>;

/** One answer's figures and rating, for the owner alone: found by when it began and what it says. */
export const OwnAnswer = langfusePlugin.remote("answer", {
	version: 1,
	params: { at: int({ min: 0 }), key: str({ min: 1, max: 20 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { figures: union([AnswerFigures, nul()]) },
	methods: { rate: method(Rating) },
});

/** A share: how many of how many, and the 95% interval of it. */
export const Share = obj({ yes: Count, of: Count });
export type Share = Static<typeof Share>;

const Week = obj({
	from: Time,
	/** Answers he neither corrected nor asked about again, of those he wrote after. */
	right: Share,
	/** Answers without a next message of his. */
	silent: Count,
	/** "Done" that he then corrected, of all "done" he wrote after. */
	undone: Share,
	/** Runs that failed or got stuck. */
	trouble: Share,
	unchecked: Count,
	runs: Count,
	waitMs: union([Amount, nul()]),
	slowWaitMs: union([Amount, nul()]),
	speed: Amount,
	cost: Amount,
	usualCost: Amount,
	tokens: Count,
	cachedTokens: Count,
	models: arr(
		obj({ model: str(), runs: Count, waitMs: union([Amount, nul()]), speed: Amount, cost: Amount, tokens: Count }),
	),
	projects: arr(obj({ project: str(), runs: Count, cost: Amount })),
});
export type Week = Static<typeof Week>;

/** One day of a week. */
export const Day = obj({ from: Time, runs: Count, wrong: Count, cost: Amount });
export type Day = Static<typeof Day>;

/** Why a run stands among those that went wrong. */
export const TROUBLES = [
	"down",
	"undone",
	"corrected",
	"unclear",
	"failed",
	"stuck",
	"unchecked",
	"expensive",
	"slow",
] as const;
export type Trouble = (typeof TROUBLES)[number];

/** A run in the page's list. */
export const ListedRun = obj({
	trace: str(),
	/** Where it is: its chat, and the answer in it (0: none). */
	session: SessionId,
	conversation: str(),
	chat: str(),
	project: str(),
	at: Time,
	answerEntry: Count,
	cost: Amount,
	troubles: arr(oneOf(...TROUBLES)),
	/** The tool it got stuck on. */
	tool: str(),
	kind: str(),
	rating: Rating,
});
export type ListedRun = Static<typeof ListedRun>;

/** A run for him to mark: was this answer right first time? Its texts are masked, and gone once marked. */
export const Card = obj({ trace: str(), request: str(), answer: str(), next: str() });
export type Card = Static<typeof Card>;

/** How right Jev is, by his marks. */
export const Judge = obj({
	/** The chance from which an answer counts as corrected or unclear; 2: no number can be shown yet. */
	cutoff: num(),
	/** Of the marked runs it flags, how many were wrong; of those wrong, how many it flags. */
	flagged: Share,
	found: Share,
	marks: Count,
	cards: Count,
	/** What this week's questions cost, and whether they stopped for it. */
	spent: Amount,
	stopped: bool(),
	trouble: str(),
});
export type Judge = Static<typeof Judge>;

/** The kinds of finding the weekly run saves with a run, and what each may say. */
export const FINDINGS = {
	claims: ["proven", "unproven", "false"],
	rules: ["kept", "broken"],
	questions: ["fine", "needless"],
	cause: ["none", "instructions", "misread", "tool", "context", "model", "plugin"],
} as const;
export type Finding = keyof typeof FINDINGS;
export const FINDING_KINDS = ["claims", "rules", "questions", "cause"] as const;

/** A run chosen for the weekly run to read. */
export const ChosenRun = obj({
	trace: Trace,
	/** Nobody flagged it: picked at random. */
	random: bool(),
	/** He is asked to rate it. */
	rate: bool(),
	troubles: arr(oneOf(...TROUBLES)),
	tool: str(),
	/** The kind of correction Jev read in his next message. */
	kind: str(),
	chat: str(),
	project: str(),
	at: str(),
	ending: oneOf(...ENDINGS),
	saysDone: bool(),
	calls: Count,
	errors: arr(obj({ tool: str(), count: Count })),
	cost: Amount,
	waitMs: union([Amount, nul()]),
	models: arr(str()),
	rating: Rating,
	/** The runs of its helpers. */
	helpers: arr(Trace),
});

/** What the weekly run gets of a week. */
export const WeekTold = obj({
	from: str(),
	to: str(),
	/** The week isn't over yet. */
	unfinished: bool(),
	week: Week,
	before: Week,
	change: oneOf("better", "worse", "none"),
	/** The 95% interval of how much larger right first time is than the week before. */
	difference: arr(num()),
	line: arr(obj({ from: str(), right: Share })),
	judge: Judge,
	/** What keeps the record from being whole; empty: nothing. */
	missing: arr(str()),
	rated: arr(obj({ trace: Trace, rating: Rating })),
	/** Langfuse's own evaluators next to what he said. */
	trial: obj({
		since: str(),
		/** Four weeks and 30 rated runs. */
		enough: bool(),
		rows: arr(obj({ question: str(), runs: Count, agreed: Count, falseAlarms: Count, good: Count })),
	}),
	/** Files to read: his rules, and the reports before this one, the newest first. */
	rules: str(),
	reports: arr(str()),
});

/** A piece of a run as text, and how many there are. */
export const RunTold = obj({ text: str(), pieces: Count });
export const Filed = obj({ file: str() });

/** Every run, for the agents of a place that holds a `ReaderKind` alone: the weekly run's. */
export const Reader = langfusePlugin.remote("reading", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		week: method(obj({ back: int({ min: 0, max: 60 }) }), WeekTold),
		choose: method(obj({ back: int({ min: 0, max: 60 }) }), arr(ChosenRun)),
		tell: method(
			obj({ trace: Trace, piece: int({ min: 1, max: 1_000 }), step: int({ min: 0, max: 10_000 }) }),
			RunTold,
		),
		find: method(
			obj({ trace: Trace, kind: oneOf(...FINDING_KINDS), says: str({ max: 40 }), why: str({ min: 1, max: 600 }) }),
		),
		report: method(
			obj({ back: int({ min: 0, max: 60 }), lead: str({ min: 1, max: 800 }), body: str({ min: 1, max: 60_000 }) }),
			Filed,
		),
	},
});

/** The page Langfuse, for the owner alone. */
export const OwnHealth = langfusePlugin.remote("numbers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** Grows with anything the page shows. */
		revision: int(),
		/** What keeps runs from Langfuse (`""`: nothing), and how many pieces wait. */
		sending: obj({ trouble: str(), waiting: Count, dropped: Count }),
		importing: obj({ running: bool(), chats: Count, left: Count, archived: Count }),
		/** Langfuse's page of the project; `""`: not known yet. */
		link: str(),
		judge: Judge,
	},
	methods: {
		/** The week `back` weeks ago (0: this one, 1: the last whole one) with the one before it. */
		week: method(
			obj({ back: int({ min: 0, max: 60 }) }),
			obj({
				week: Week,
				before: Week,
				/** Its seven days. */
				days: arr(Day),
				/** Whether right first time differs by more than chance. */
				change: oneOf("better", "worse", "none"),
				line: arr(obj({ from: Time, right: Share })),
				runs: arr(ListedRun),
			}),
		),
		rate: method(obj({ trace: Trace, rating: Rating })),
		cards: method(obj({}), arr(Card)),
		/** `wrong`: he had to correct it or ask again. */
		mark: method(obj({ trace: Trace, wrong: bool() })),
	},
});
