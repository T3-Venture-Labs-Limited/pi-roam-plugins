// Looks for lessons, from the server: when he rejected or changed something, a locked chat gets the pairs of one Inbox
// and may only write lessons. It never runs without news, and what it was given goes nowhere else.

import type { Ctx, EpochMs, PiRoamPrincipal, Reference } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { endOf, firstMessage, isThere, modelNow, newChat, putAway } from "../chats.ts";
import { DraftingKind, LessonsEntry } from "../contract.ts";
import { now } from "../env.ts";
import type { NeedsSettings } from "../own.ts";
import type { LessonsStore } from "./store.ts";
import { lookText } from "./words.ts";

type Store = Reference<typeof LessonsStore>;

/** The longest a look may take. */
const STUCK_MS = 20 * 60_000;
/** How long its end may take to be told before the chat is asked. */
const LATE_MS = 60_000;

const at = (): EpochMs => now() as EpochMs;

/** Has what is new looked at for lessons, one Inbox at a time; nothing new: nothing runs. */
export async function learn(store: Store, model: NeedsSettings["model"], root: Ctx<PiRoamPrincipal>): Promise<void> {
	const look = await store.take({ now: at() }, root);
	if (look === null) return;
	try {
		const pi = await (await root.get(Things, {})).pi({}, root);
		const choice = await modelNow(model, "low", pi, root);
		const session = await newChat("Lessons", DraftingKind, choice, root);
		await store.started({ session, side: look.side, now: at() }, root);
		const entry = { kind: LessonsEntry.kind, data: { count: look.items.length } };
		await firstMessage(session, "Inbox", entry, lookText(look), root);
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		const why = error instanceof Error ? error.message : String(error);
		await store.ended({ side: look.side, problem: why.slice(0, 300), now: at() }, root);
	}
}

/** Ends a look that never came to its end, and puts its chats away. */
export async function tidyLooks(store: Store, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const { session, workingAt } = store.round.value;
	if (workingAt !== 0 && now() - workingAt >= LATE_MS) {
		const problem = !(await isThere(session, root))
			? "The chat that looked for lessons is gone."
			: now() - workingAt >= STUCK_MS
				? "Looking for lessons took too long."
				: await endOf(session, root);
		if (problem !== undefined) await store.ended({ side: store.round.value.side, problem, now: at() }, root);
	}
	await putAway(
		await store.rounds({}, root),
		workingAt === 0 ? undefined : session,
		(gone) => store.roundGone(gone, root),
		root,
	);
}
