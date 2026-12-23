// What the memory reads of a chat's conversations on its worker: whom a run works for, his newest message with the end of
// the answer before it, and where a conversation works.

import type { Context, PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	drawnInput,
	inputAuthor,
	inputChat,
	saidParts,
} from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type AskedBy, type Folder, SAID_MAX } from "./own.ts";

/** How many entries back a run's messages are looked for: past them every asker seen counts. */
const LOOKED_BACK = 1_000;
const PAGE = 50;

/** A run at hand: who it works for, its newest input, and his newest message in it. */
export type RunAtHand = {
	readonly askedBy: AskedBy;
	/** The newest input's entry, `0`: there is none. */
	readonly input: number;
	/** What a person wrote last, `undefined`: nobody did in this run. */
	readonly said: { readonly at: number; readonly text: string; readonly before: string } | undefined;
	/**
	 * Whether what a person typed here is the newest that came in, and nothing in the run is from a plugin (an automation's
	 * message, what a widget sent in their name) or from others who chat beside it. A run that was stopped counts with the
	 * next one: it has no answer that ended it.
	 */
	readonly typed: boolean;
};

/** Reads the run at hand of conversation `id`; one another agent asked works for the main conversation's askers too. */
export async function runAtHand(
	harness: OpenHarness,
	id: ConversationId,
	main: ConversationKey | undefined,
	context: Context,
): Promise<RunAtHand> {
	const people = new Set<PersonId>();
	const sessions = new Set<SessionId>();
	let input = 0;
	let mine: { readonly at: number; readonly text: string } | undefined;
	let before = "";
	let typed = false;
	let others = false;
	const look = async (conversation: ConversationId, own: boolean) => {
		let passedOn = false;
		let whole = false;
		let seen = 0;
		for await (const entry of backwards(harness, conversation, context)) {
			seen++;
			if (isFinalAnswer(entry)) {
				if (own) before = answerText(entry);
				whole = true;
				break;
			}
			const author = inputAuthor(entry);
			if (author === undefined) continue;
			const byHand = author.kind === "person" && drawnInput(entry) === undefined;
			if (own && input === 0) {
				input = entry.id;
				typed = byHand;
			}
			if (author.kind === "plugin" || (author.kind === "person" && !byHand) || inputChat(entry) !== undefined)
				others = true;
			if (author.kind === "person") {
				people.add(author.person);
				if (own) mine ??= { at: entry.id, text: writtenIn(entry) };
			} else if (author.kind === "agent") sessions.add(author.session);
			else if (author.kind === "conversation" || author.kind === "subagent") passedOn = true;
		}
		// Past what is looked back, somebody else may have written too.
		if (own && !whole && seen >= LOOKED_BACK) others = true;
		// A subagent works for whoever the main agent works for.
		if (own && passedOn && main !== undefined && conversationKey(conversation) !== main)
			await look(conversationId(main), false);
	};
	await look(id, true);
	return {
		askedBy: { people: [...people], sessions: [...sessions] },
		input,
		typed: typed && !others,
		said:
			mine === undefined
				? undefined
				: { at: mine.at, text: mine.text.slice(0, SAID_MAX), before: before.slice(-SAID_MAX) },
	};
}

/** The newest input's entry of conversation `id` after entry `since`; `undefined`: none came. */
export async function inputSince(
	harness: OpenHarness,
	id: ConversationId,
	since: number,
	context: Context,
): Promise<{ readonly input: number | undefined; readonly last: number }> {
	let last = since;
	let input: number | undefined;
	for await (const entry of backwards(harness, id, context)) {
		if (entry.id <= since) break;
		last = Math.max(last, entry.id);
		if (input === undefined && inputAuthor(entry) !== undefined) input = entry.id;
	}
	return { input, last };
}

/** The newest entries of `conversation` first, `LOOKED_BACK` at most. */
async function* backwards(harness: OpenHarness, conversation: ConversationId, context: Context) {
	const held = await harness.durable.conversation(conversation, context);
	let cursor: Parameters<NonNullable<typeof held>["entries"]>[2];
	for (let seen = 0; held !== undefined && seen < LOOKED_BACK; seen += PAGE) {
		const page = await held.entries({ order: "descending" }, PAGE, cursor, context);
		yield* page.items;
		cursor = page.next;
		if (cursor === undefined) return;
	}
}

/** Whether `entry` is an answer that ended a run: one that calls no tool. */
function isFinalAnswer({ kind, model }: EntryRecord): boolean {
	const message = model?.[0];
	return (
		kind === "pi.assistant" &&
		message?.role === "assistant" &&
		!message.content.some(({ type }) => type === "toolCall")
	);
}

function answerText({ model }: EntryRecord): string {
	const message = model?.[0];
	if (message?.role !== "assistant") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** What a person wrote in `entry`, without what Pi puts around it. */
function writtenIn(entry: EntryRecord & { readonly id: EntryId }): string {
	const message = entry.model?.[0];
	if (message?.role !== "user" || typeof message.content === "string") return "";
	return saidParts(message.content, entry)
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("\n");
}

/** Where conversation `key` works, `null`: nowhere. */
export async function folderOf(harness: OpenHarness, key: ConversationKey, context: Context): Promise<Folder | null> {
	const location = await harness.location(key, context);
	return location === undefined ? null : { path: location.folder, machine: location.machine };
}
