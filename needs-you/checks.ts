// Looks for messages: every place that is on is asked what is new, and every conversation still on the page is read
// again, so one he answered on his phone goes. No agent takes part. A place that fails is named, and what it had stays.

import { type Ctx, type EpochMs, type PiRoamPrincipal, type Reference, reportError } from "@earendil-works/pi-roam/v1";
import { now } from "./env.ts";
import type { LessonsStore } from "./lessons/store.ts";
import type { PlaceState } from "./own.ts";
import * as beeper from "./places/beeper.ts";
import * as gmail from "./places/gmail.ts";
import { isMailbox, read } from "./places/index.ts";
import { type Address, type Found, MAILBOXES, PLACES, PlaceError, type PlaceId } from "./places/types.ts";
import { messagesOf } from "./saving.ts";
import { SIDES, sideOf } from "./sides.ts";
import { type TalksStore, talkId } from "./talks-store.ts";

/** How long a check of one place may take. */
const PLACE_MS = 4 * 60_000;
/** How many conversations of one place are read again at once. */
const AT_ONCE = 4;
/** The most of spare@example.net on the page (`Reply queue.md`). */
const FEW = 5;

const at = (): EpochMs => now() as EpochMs;

/** Runs `fn` over `items`, `AT_ONCE` at a time. */
async function eachOf<T>(items: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
	const rest = [...items];
	await Promise.all(
		Array.from({ length: AT_ONCE }, async () => {
			for (let item = rest.shift(); item !== undefined; item = rest.shift()) await fn(item);
		}),
	);
}

/** How a check went (see `checkAll`). */
export type CheckEnd = { readonly looked: boolean; readonly again: boolean };

/**
 * Checks every place that is on, and settles when all are done; `root` ending ends it. `looked`: any could be looked at;
 * with none it was no check, and its time stays due. `again`: one failed that may work in a few minutes (just awake, no
 * network yet), unlike a closed Beeper or a sign-in, which wait for him.
 */
export async function checkAll(
	store: Reference<typeof TalksStore>,
	lessons: Reference<typeof LessonsStore>,
	root: Ctx<PiRoamPrincipal>,
): Promise<CheckEnd> {
	const { off } = store.settings.value;
	const on = PLACES.filter((place) => !off.includes(place));
	const open = await store.open({}, root);
	const networks = new Set(on.filter((place) => !isMailbox(place)));
	const checks = MAILBOXES.filter((box) => on.includes(box)).map((box) =>
		one(store, lessons, [box], open, root, async (signal) => {
			const known = await knownOf(store, [box], root);
			const { handled, ...found } = await gmail.check(box, known, signal);
			await store.passed({ place: box, rows: [...handled], now: at() }, root);
			return { ...found, skipped: [], trouble: [] };
		}),
	);
	if (networks.size > 0)
		checks.push(
			one(store, lessons, [...networks], open, root, async (signal) => {
				return beeper.check(networks, await knownOf(store, [...networks], root), signal);
			}),
		);
	const ends = await Promise.all(checks);
	const looked = ends.length === 0 || ends.includes("ok");
	if (looked) await store.checked({ now: at() }, root);
	return { looked, again: ends.includes("failed") };
}

/** The newest message known of each conversation of `places`, by its id there. */
async function knownOf(
	store: Reference<typeof TalksStore>,
	places: readonly PlaceId[],
	root: Ctx<PiRoamPrincipal>,
): Promise<ReadonlyMap<string, string>> {
	return new Map((await store.known({ places: [...places] }, root)).map(({ key, version }) => [key, version]));
}

type Checked = Found & {
	readonly skipped: readonly string[];
	readonly trouble: readonly { readonly place: PlaceId; readonly why: string }[];
};

/** Checks `places`, which stand or fall together, and reads their open conversations again; how that went. */
async function one(
	store: Reference<typeof TalksStore>,
	lessons: Reference<typeof LessonsStore>,
	places: readonly PlaceId[],
	open: readonly (Address & { readonly talk: string })[],
	root: Ctx<PiRoamPrincipal>,
	look: (signal: AbortSignal) => Promise<Checked>,
): Promise<"ok" | PlaceError["kind"]> {
	const signal = AbortSignal.any([AbortSignal.timeout(PLACE_MS), ...(root.abortSignal ? [root.abortSignal] : [])]);
	const tell = (state: Pick<PlaceState, "kind" | "why" | "left">, of: readonly PlaceId[] = places) =>
		Promise.all(
			of.map((place) => store.place({ place, ...state, since: (state.kind === "ok" ? 0 : at()) as EpochMs }, root)),
		);
	try {
		const { conversations, left, skipped, trouble } = await look(signal);
		const fresh = new Set(conversations.map(({ key }) => key));
		const again = open.filter(({ place, key }) => places.includes(place) && !fresh.has(key));
		const unread: PlaceError[] = [];
		let gone = 0;
		await eachOf(again, async ({ talk, ...address }) => {
			try {
				const reading = await read(address, signal);
				await lessons.heard({ talk, messages: messagesOf(reading), now: at() }, root);
				const moved = reading.kind === "waiting" && talkId(reading.conversation) !== talk;
				if (reading.kind === "waiting") await store.found({ conversation: reading.conversation, now: at() }, root);
				// Chats of one person that Beeper shows as one: they may wait in another of them now.
				// Put away, it may come back to the inbox: then it is a new one, so nothing of it is remembered.
				if (reading.kind === "gone") await store.forget({ talk }, root);
				else if (reading.kind === "answered" || moved) await store.ended({ talk, now: at() }, root);
				else return;
				gone++;
			} catch (error) {
				// One that can't be read stays as it is; a place that can't be reached is said.
				if (!(error instanceof PlaceError) || error.kind !== "failed") throw error;
				unread.push(error);
			}
		});
		if (unread.length > 1 && unread.length === again.length) throw unread[0]!;
		const room = places.includes("spare@example.net") ? Math.max(0, FEW - (again.length - gone)) : Infinity;
		for (const conversation of conversations) {
			const messages = messagesOf({ kind: "waiting", conversation, draft: "" });
			await lessons.heard({ talk: talkId(conversation), messages, now: at() }, root);
		}
		const taken = conversations.slice(0, room);
		for (const conversation of taken) await store.found({ conversation, now: at() }, root);
		// A draft he took off the page: what he made of it may have gone out since.
		const seen = new Set([...fresh, ...again.map(({ key }) => key)]);
		const unsent = (await lessons.unsent({}, root)).filter(
			({ place, key }) => places.includes(place) && !seen.has(key),
		);
		await eachOf(unsent, async ({ talk, ...address }) => {
			try {
				const reading = await read(address, signal);
				await lessons.heard({ talk, messages: messagesOf(reading), now: at() }, root);
			} catch (error) {
				// Looked for again at the next check; a place that fails is said by the ones above.
				if (!(error instanceof PlaceError) || error.kind !== "failed") throw error;
			}
		});
		const waiting = left + conversations.length - taken.length;
		await tell({ kind: "ok", why: "", left: 0 });
		// Beeper's limit is over all its networks: the first of them in each Inbox says how many are left.
		const says = SIDES.flatMap((side) => places.filter((place) => sideOf(place) === side).slice(0, 1));
		if (waiting > 0) await tell({ kind: "ok", why: "", left: waiting }, says);
		for (const { place, why } of trouble) await tell({ kind: "failed", why, left: 0 }, [place]);
		if (skipped.length > 0) await tell({ kind: "skipped", why: skipped.join(", "), left: 0 }, ["instagram"]);
		return "ok";
	} catch (error) {
		// The server or this code is stopping: the next start checks again.
		if (root.abortSignal?.aborted === true) throw error;
		if (error instanceof PlaceError) {
			await tell({ kind: error.kind, why: error.message, left: 0 });
			return error.kind;
		}
		if (signal.aborted) await tell({ kind: "failed", why: "It took too long", left: 0 });
		else {
			reportError("needs-you: a check failed", error, root);
			await tell({ kind: "failed", why: "Something unexpected went wrong", left: 0 });
		}
		return "failed";
	}
}
