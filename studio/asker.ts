// Whom a session's agents work for in a call, read from the conversation: the newest input a person sent, seen through
// the ones that only carry work on (Studio's own news of a finished job, a subagent's report), and through the main
// agent for a subagent it wrote to. Another agent's message or another plugin's (an automation) is nobody's: the server
// then asks everyone let into the session (`may-use.ts`).
import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { studioPlugin } from "./plugin.ts";

type Durable = OpenHarness["durable"];

/** How many entries a step of the walk reads. */
const PAGE = 50;

/** A subagent of a subagent of …: no deeper. */
const DEPTH = 8;

/** The person conversation `key`'s agents work for now, `null` for none. */
export async function askerOf(
	durable: Durable,
	key: ConversationKey,
	context: Context,
	depth = 0,
): Promise<PersonId | null> {
	const conversation = await durable.conversation(conversationId(key), context);
	if (conversation === undefined || depth > DEPTH) return null;
	let page = await conversation.entries({ order: "descending" }, PAGE, undefined, context);
	for (;;) {
		for (const entry of page.items) {
			const author = inputAuthor(entry);
			if (author === undefined || author.kind === "subagent") continue;
			if (author.kind === "plugin" && author.plugin === studioPlugin.name) continue;
			if (author.kind === "person") return author.person;
			// The main agent's word to a subagent is its own asker's; a sibling's or a subagent's to the main agent carries on.
			if (author.kind === "conversation" && author.main === true)
				return askerOf(durable, author.conversation, context, depth + 1);
			if (author.kind === "conversation") continue;
			return null;
		}
		if (page.next === undefined) return null;
		page = await conversation.entries({ order: "descending" }, PAGE, page.next, context);
	}
}

/** The newest picture a person put into conversation `key`: its bytes and when. */
export async function newestPicture(
	durable: Durable,
	key: ConversationKey,
	context: Context,
): Promise<{ readonly bytes: Uint8Array; readonly at: number } | undefined> {
	const conversation = await durable.conversation(conversationId(key), context);
	if (conversation === undefined) return undefined;
	const { items } = await conversation.entries({ order: "descending" }, 100, undefined, context);
	for (const entry of items) {
		if (inputAuthor(entry) === undefined) continue;
		for (const message of entry.model ?? []) {
			if (message.role !== "user" || typeof message.content === "string") continue;
			const picture = message.content.findLast((part) => part.type === "image");
			if (picture?.type === "image") return { bytes: Buffer.from(picture.data, "base64"), at: message.timestamp };
		}
	}
	return undefined;
}
