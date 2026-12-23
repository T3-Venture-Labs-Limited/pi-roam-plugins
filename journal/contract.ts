// What the plugin declares for others: the Journal, a thing in his folder "Personal" with a page, and what makes a chat
// the one that prepares a day. A thing says nothing of what is written: that is the owner's object (`own.ts`).

import { bool, obj, viewer } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { journalPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages };

/** The Journal. Made by the plugin alone (`homes.ts`). */
export const JournalKind = journalPlugin.thing("journal", {
	version: 1,
	state: { ready: bool() },
	ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** Its page. */
export const JournalView = journalPlugin.view("page");

/** The folders right below the top: where the Journal lives. */
export const Folders = journalPlugin.selection("folders", {
	kinds: [Project],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The Journal wherever he moved it: what its button at the top opens. */
export const Pages = journalPlugin.selection("pages", {
	kinds: [JournalKind],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/**
 * What makes a chat one that prepares or answers: its agent gets its one tool from it. Made by the plugin alone, in chats
 * of its own, fixed there.
 */
export const GuideKind = journalPlugin.thing("guide", {
	version: 1,
	state: { ready: bool() },
	ticks: { use: { label: messages.message("tickGuide"), for: "agents", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** The message that gives such a chat its work: what the transcript shows of it. */
export const AskEntry = journalPlugin.entry<{ readonly what: "day" | "answer" | "look" }>("ask");
