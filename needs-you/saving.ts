// Saves a reply as a draft, one road for each (design, decision 11): taken, read again, saved, read back, settled.
// A reply is stored as being saved before anything is written outside, so a stop in between goes the same road again,
// and the place then finds the draft that is there already. Nothing here can send.

import { type Ctx, type EpochMs, type PiRoamPrincipal, type Reference, reportError } from "@earendil-works/pi-roam/v1";
import { now } from "./env.ts";
import type { LessonsStore } from "./lessons/store.ts";
import type { Outcome } from "./own.ts";
import { read, saveDraft } from "./places/index.ts";
import { addTask, type NewTask } from "./places/todoist.ts";
import { type Conversation, PlaceError, type Reading } from "./places/types.ts";
import { type Saving, type TalksStore, talkId } from "./talks-store.ts";

/** How long one reply or task may take. */
const SAVE_MS = 3 * 60_000;

type Store = Reference<typeof TalksStore>;
type Lessons = Reference<typeof LessonsStore>;

const at = (): EpochMs => now() as EpochMs;
const outcome = (kind: Outcome["kind"], why = ""): Outcome => ({ kind, why });

/** The rest of a road for a taken conversation; settles it whatever happens, but when the server stops. */
async function settled(
	store: Store,
	{ talk }: Saving,
	root: Ctx<PiRoamPrincipal>,
	road: (signal: AbortSignal) => Promise<Outcome>,
): Promise<Outcome> {
	const signal = AbortSignal.any([AbortSignal.timeout(SAVE_MS), ...(root.abortSignal ? [root.abortSignal] : [])]);
	try {
		return await road(signal);
	} catch (error) {
		// It stays as being saved: the next start goes on with it.
		if (root.abortSignal?.aborted === true) throw error;
		if (!(error instanceof PlaceError) && !signal.aborted) reportError("needs-you: saving failed", error, root);
		const why =
			error instanceof PlaceError ? error.message : signal.aborted ? "It took too long" : "Something went wrong";
		await store.settle({ talk, kind: "open", problem: why, now: at() }, root);
		return outcome("failed", why);
	}
}

/** What was said in a conversation just read, as the lessons hear it. */
export const messagesOf = (reading: Reading): { id: string; mine: boolean; text: string }[] =>
	(reading.kind === "waiting" ? reading.conversation.messages : reading.messages).map(({ id, mine, text }) => ({
		id,
		mine,
		text,
	}));

/** Saves a taken conversation's text as a draft in it. */
async function saveTaken(store: Store, lessons: Lessons, taken: Saving, root: Ctx<PiRoamPrincipal>): Promise<Outcome> {
	return settled(store, taken, root, async (signal) => {
		const { talk, version, text } = taken;
		// Written by our own reading alone (`TalksStore.found`).
		const conversation = taken.conversation as Conversation;
		const reading = await read(conversation, signal);
		await lessons.heard({ talk, messages: messagesOf(reading), now: at() }, root);
		if (reading.kind !== "waiting") {
			await store.settle({ talk, kind: "done", problem: "", now: at() }, root);
			return outcome(reading.kind === "answered" ? "answered" : "gone");
		}
		if (reading.conversation.version !== version) {
			// Chats of one person that Beeper shows as one: the newer message may be in another of them.
			const same = talkId(reading.conversation) === talk;
			await store.settle({ talk, kind: same ? "open" : "done", problem: "", now: at() }, root);
			await store.found({ conversation: reading.conversation, now: at() }, root);
			return outcome("changed");
		}
		const saved = await saveDraft(conversation, text, signal);
		switch (saved.kind) {
			case "saved":
				await lessons.saved({ talk, suggested: taken.draft, text, now: at() }, root);
				await store.settle({ talk, kind: "saved", problem: "", now: at() }, root);
				return outcome("done");
			case "occupied":
				await store.settle(
					{ talk, kind: "open", problem: "There is another draft in it already.", now: at() },
					root,
				);
				return outcome("occupied");
			case "wrong":
				await store.settle(
					{
						talk,
						// With the drafts to send, not open again: another press would only make another stray draft.
						kind: "saved",
						problem: `This draft isn't right yet: ${saved.why}`,
						link: saved.link,
						now: at(),
					},
					root,
				);
				return outcome("wrong", saved.why);
		}
	});
}

/** Saves his reply as a draft: what became of it. */
export async function saveReply(
	store: Store,
	lessons: Lessons,
	reply: { readonly talk: string; readonly version: string; readonly text: string },
	root: Ctx<PiRoamPrincipal>,
): Promise<Outcome> {
	const taken = await store.take(reply, root);
	return taken.kind === "taken" ? saveTaken(store, lessons, taken.saving, root) : outcome(taken.kind);
}

/** Goes on with what a stop left being saved: a text is a draft, none is a task. */
export async function saveLeft(store: Store, lessons: Lessons, root: Ctx<PiRoamPrincipal>): Promise<void> {
	for (const taken of await store.saving({}, root))
		await (taken.text === "" ? addTaken(store, taken, root) : saveTaken(store, lessons, taken, root));
}

/** The Todoist task of a taken mail; the mail's id in it keeps a second one away, also one ohmydsh made. */
function taskOf({ conversation, version, title, priority, reason }: Saving): NewTask {
	const { who, subject, link, key } = conversation as Conversation;
	return {
		title: title || subject || `Mail from ${who}`,
		priority: Math.min(4, Math.max(1, priority)) as NewTask["priority"],
		description: [`From: ${who}`, `Subject: ${subject}`, link, reason].filter((line) => line !== "").join("\n"),
		mark: version,
		thread: key,
	};
}

async function addTaken(store: Store, taken: Saving, root: Ctx<PiRoamPrincipal>): Promise<Outcome> {
	return settled(store, taken, root, async (signal) => {
		await addTask(taskOf(taken), signal);
		await store.settle({ talk: taken.talk, kind: "done", problem: "", now: at() }, root);
		return outcome("done");
	});
}

/** Adds a mail's task to Todoist, unless it has one, and takes the mail off the page. */
export async function saveTask(
	store: Store,
	named: { readonly talk: string; readonly version: string },
	root: Ctx<PiRoamPrincipal>,
): Promise<Outcome> {
	const taken = await store.take({ ...named, text: "" }, root);
	return taken.kind === "taken" ? addTaken(store, taken.saving, root) : outcome(taken.kind);
}
