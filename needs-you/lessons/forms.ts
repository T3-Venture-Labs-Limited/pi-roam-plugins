// What a lesson is: one short rule about how he answers, and where it holds.

import { bool, type EpochMs, int, obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";

/** Where a lesson holds: the whole Inbox, a channel, or replies to customers or to partners. */
export const WHERES = [
	"all",
	"customers",
	"partners",
	"email",
	"whatsapp",
	"linkedin",
	"x",
	"slack",
	"instagram",
] as const;

/** Where a lesson holds (see `WHERES`). */
export const Where = oneOf(...WHERES);

/** Where a lesson holds (see `WHERES`). */
export type Where = Static<typeof Where>;

/** The longest lesson. */
export const LESSON_MAX = 240;
/** The most lessons of one Inbox. */
export const LESSONS_MAX = 30;

/** A lesson as he sees it. */
export const Lesson = obj({
	id: str({ min: 1, max: 60 }),
	where: Where,
	text: str(),
	/** `me`: he wrote or changed it himself, so no agent replaces it. */
	from: oneOf("reject", "change", "me"),
	at: int<EpochMs>({ min: 0 }),
});

/** A lesson (see `Lesson`). */
export type Lesson = Static<typeof Lesson>;

/** How the learning of an Inbox stands. */
export const Learning = obj({
	/** Why the last look for lessons didn't work (`""`: it did). */
	problem: str(),
	/** How many suggestions he used in the last four weeks, and how many of them with the same words. */
	used: int({ min: 0 }),
	same: int({ min: 0 }),
	/** A look is under way. */
	working: bool(),
});

/** How the learning of an Inbox stands (see `Learning`). */
export type Learning = Static<typeof Learning>;

/** The fields of a `NewLesson`. */
export const NEW_LESSON = {
	/** What it comes from: the `id` of an item it was given. */
	item: str({ min: 1, max: 60 }),
	text: str({ min: 5, max: LESSON_MAX }),
	where: Where,
	/** The id of the lesson it takes the place of; `""`: none. */
	replaces: str({ max: 60 }),
};

/** A lesson as the learning agent gives it. */
export const NewLesson = obj(NEW_LESSON);

/** A lesson as the learning agent gives it (see `NewLesson`). */
export type NewLesson = Static<typeof NewLesson>;
