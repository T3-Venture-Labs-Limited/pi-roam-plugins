// What Content's own facets share: the owner's object of a side, the only way to the ideas, and the object a Content
// chat's own worker reaches.

import {
	arr,
	bool,
	bytes,
	type EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { needsPlugin } from "../plugin.ts";
import { SIDES } from "../sides.ts";
import { PLACES_TO_LOOK, SIZES } from "./forms.ts";
import { THREAD_MAX } from "./posts.ts";

const Time = int<EpochMs>({ min: 0 });
const Id = str({ min: 1, max: 60 });

/** The longest text of a post that is kept: far over what either platform takes, so he sees what is too much. */
const POST_MAX = 10_000;
const X = arr(str({ max: POST_MAX }), { max: THREAD_MAX });
const LinkedIn = str({ max: POST_MAX });

/** Where an idea stands. */
const State = oneOf("proposed", "approved", "rejected", "expired");
/**
 * What an approved idea waits for. `waits`: its work begins soon; `drawing`: the agent draws; `saving`: it becomes a
 * draft; `saved`: it is in Typefully; `stuck`: something went wrong, he says what happens; `none`: it isn't approved.
 */
const Step = oneOf("none", "waits", "drawing", "saving", "saved", "stuck");

/** Where a fact of an idea is from. */
export const Source = obj({ title: str({ max: 300 }), url: str({ max: 2_000 }) });

/** An idea, whole. */
export const Idea = obj({
	id: Id,
	/** The day it was written for, `2026-12-23`. */
	day: str(),
	topic: str(),
	pillar: str(),
	/** Why someone would send it on. */
	why: str(),
	sources: arr(Source),
	/** What the picture will show. */
	visual: str(),
	/** What only he can check. */
	check: str(),
	x: X,
	linkedin: LinkedIn,
	/** The first comment on LinkedIn, or reply on X: he places it by hand. */
	comment: str(),
	state: State,
	step: Step,
	/** His own words at Reject, or for another picture. */
	reason: str(),
	/** He changed the texts. */
	edited: bool(),
	/** A picture is there; another one has another name. `""`: none. */
	picture: str(),
	alt: str(),
	/** The draft in Typefully; `""`: none. */
	link: str(),
	problem: str(),
	/** The work on it hasn't begun: his decision can be taken back. */
	undo: bool(),
});

/** An idea (see `Idea`). */
export type Idea = Static<typeof Idea>;

/** A post that is only in Typefully, as it is there now. */
export const Placed = obj({
	id: Id,
	topic: str(),
	pillar: str(),
	x: arr(str()),
	linkedin: str(),
	/** How many pictures it has there. */
	pictures: int({ min: 0 }),
	link: str(),
	/** Why its words can't be shown (`""`: they are). */
	problem: str(),
});

/** A post that is only in Typefully (see `Placed`). */
export type Placed = Static<typeof Placed>;

/** One line of the list: an idea, or a post that is only in Typefully. */
export const IdeaRow = obj({
	id: Id,
	mark: str(),
	day: str(),
	topic: str(),
	pillar: str(),
	state: State,
	step: Step,
	problem: bool(),
	/** Where the page has it. */
	tab: oneOf("review", "drafts", "scheduled", "rejected"),
	/** When Typefully posts it (0: it has no time), and whether that failed. */
	planned: Time,
	failed: bool(),
	/** For a post that is only in Typefully: when it was last changed there. */
	edited: Time,
	x: bool(),
	linkedin: bool(),
});

/** One line of the list (see `IdeaRow`). */
export type IdeaRow = Static<typeof IdeaRow>;

/** What he chose for a side. */
export const ContentSettings = obj({
	/** Ideas come by themselves. */
	on: bool(),
	time: str({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }),
	weekdays: bool(),
	/** What writes them; `null`: Sonnet 5.6 of his Anthropic account. */
	model: union([ModelChoice, nul()]),
});

/** What he chose for a side (see `ContentSettings`). */
export type ContentSettings = Static<typeof ContentSettings>;

/** How a side stands. */
export const Desk = obj({
	/** When ideas were last asked for (0: never), and when they are next (0: not by themselves). */
	last: Time,
	next: Time,
	/** What an agent does now. */
	working: oneOf("", "ideas", "pictures"),
	/** When the work on his decisions begins (0: nothing waits). */
	begins: Time,
	/** Why the last work went wrong, and the model it is about. */
	problem: str(),
	model: str(),
	/** The rules the last work wrote in the Playbook: he can take one out. */
	learned: arr(str()),
});

/** How a side stands (see `Desk`). */
export type Desk = Static<typeof Desk>;

/** What became of a press. `changed`: it isn't as he saw it any more. */
export const Decided = obj({ kind: oneOf("done", "changed", "failed"), why: str() });
export type Decided = Static<typeof Decided>;

/** Post ideas of a side, for the owner alone. */
export const OwnContent = needsPlugin.remote("ideas", {
	version: 2,
	params: { side: oneOf(...SIDES) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The ideas of the last 30 days and what is in Typefully, in the order of their tabs. */
		rows: arr(IdeaRow),
		/** How the look into Typefully stands: when (0: never), and why the last one failed (`""`: it didn't). */
		typefully: obj({ at: Time, problem: str() }),
		/** How many wait for his decision. */
		open: int(),
		desk: Desk,
		settings: ContentSettings,
	},
	methods: {
		read: method(
			obj({ id: Id }),
			union([obj({ mark: str(), idea: union([Idea, nul()]), post: union([Placed, nul()]) }), nul()]),
		),
		/** Looks into Typefully, unless it just did; answers once it looked. */
		look: method(obj({ now: bool() })),
		/** A picture's PNG; `null`: it isn't that one any more. */
		picture: method(obj({ id: Id, picture: str({ min: 1, max: 40 }) }), union([bytes(), nul()])),
		/** Approves the posts as they are given: another text than the idea's is his edit. */
		approve: method(obj({ id: Id, x: X, linkedin: LinkedIn }), Decided),
		reject: method(obj({ id: Id, reason: str({ max: 2_000 }) }), Decided),
		/** Takes back his decision, while the work on it hasn't begun. */
		undo: method(obj({ id: Id }), Decided),
		/** Begins the work on his decisions now. */
		begin: method(obj({})),
		/** Another picture for an approved idea, in his words. */
		redraw: method(obj({ id: Id, wish: str({ min: 1, max: 2_000, pattern: "\\S" }) }), Decided),
		/** Goes on with one that is stuck: once more, or as a draft without a picture. */
		goOn: method(obj({ id: Id, picture: bool() }), Decided),
		/** Takes a rule an agent wrote out of the Playbook again. */
		forget: method(obj({ rule: str({ max: 1_000 }) }), Decided),
		/** Writes ideas now. */
		write: method(obj({}), Decided),
		choose: method(ContentSettings),
	},
});

/** What an agent gives as an idea. */
export const NewIdea = obj({
	topic: str({ min: 3, max: 160 }),
	pillar: str({ min: 2, max: 60 }),
	why: str({ min: 3, max: 400 }),
	sources: arr(Source, { min: 1, max: 6 }),
	visual: str({ min: 3, max: 600 }),
	check: str({ max: 600 }),
	x: X,
	linkedin: LinkedIn,
	comment: str({ max: 1_000 }),
});
export type NewIdea = Static<typeof NewIdea>;

/** A design for a picture. */
export const Design = obj({
	idea: Id,
	size: oneOf(...(Object.keys(SIZES) as (keyof typeof SIZES)[])),
	html: str({ min: 1, max: 60_000 }),
	css: str({ max: 60_000 }),
	alt: str({ min: 3, max: 600 }),
});
export type Design = Static<typeof Design>;

/** What a Content chat's own worker asks: its session is the worker's, never an argument. */
export const ContentChat = needsPlugin.remote("content-work", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		ended: method(obj({ problem: str() })),
		look: method(
			obj({ where: oneOf(...PLACES_TO_LOOK), query: str({ max: 500 }), days: int({ min: 0, max: 365 }) }),
			obj({ text: str() }),
		),
		/** Puts an idea on the page; `refused`: why not, for the agent to put right. */
		idea: method(NewIdea, obj({ refused: str() })),
		/** Draws a picture and keeps it for its idea. */
		draw: method(Design, obj({ refused: str(), png: bytes() })),
		rule: method(obj({ rule: str({ min: 10, max: 600 }) }), obj({ refused: str() })),
	},
});
