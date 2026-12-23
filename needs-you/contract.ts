// What the plugin declares for others: the two Inboxes, each a thing in a folder, and what makes a chat the one that
// drafts. A thing says nothing of what waits: that is the owner's object (`own.ts`).

import { bool, obj, viewer } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { needsPlugin } from "./plugin.ts";
import type { Side } from "./sides.ts";

// The plugin's message catalog, for translations.
export { messages };

const inbox = <S extends Side>(side: S) =>
	needsPlugin.thing(`inbox-${side}`, {
		version: 1,
		state: { ready: bool() },
		ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: viewer } },
		input: obj({}),
	});

/** The Inbox of his own channels. */
export const PersonalInbox = inbox("personal");

/** Company's Inbox. */
export const CompanyInbox = inbox("company");

/** The Inboxes, by side. Made by the plugin alone, each in its folder (`homes.ts`): only a thing's view opens in Coding. */
export const INBOXES = { personal: PersonalInbox, company: CompanyInbox } as const;

/** The pages, by side. */
export const VIEWS = {
	personal: needsPlugin.view("inbox-personal"),
	company: needsPlugin.view("inbox-company"),
} as const;

/** The page the Inboxes came from, "Needs you": a thing at the top that can't be removed, so it stays and is hidden. */
export const OldPage = needsPlugin.thing("needs-you", {
	version: 1,
	state: { ready: bool() },
	ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** The folders right below the top: where the Inboxes live. */
export const Folders = needsPlugin.selection("folders", {
	kinds: [Project],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

const content = <S extends Side>(side: S) =>
	needsPlugin.thing(`content-${side}`, {
		version: 1,
		state: { ready: bool() },
		ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: viewer } },
		input: obj({}),
	});

/** The page with post ideas for his own accounts. */
export const PersonalContent = content("personal");

/** The page with post ideas for Company's accounts. */
export const CompanyContent = content("company");

/** The Content pages, by side. */
export const CONTENTS = { personal: PersonalContent, company: CompanyContent } as const;

/** Their views, by side. */
export const CONTENT_VIEWS = {
	personal: needsPlugin.view("content-personal"),
	company: needsPlugin.view("content-company"),
} as const;

/** The four pages themselves, wherever he moved them: what the sidebar's buttons lead to. */
export const Pages = needsPlugin.selection("pages", {
	kinds: [PersonalInbox, CompanyInbox, PersonalContent, CompanyContent],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/**
 * What makes a chat the one that drafts replies: its agent gets the tool for its verdicts from it. Made by the plugin
 * alone, in chats of its own, fixed there.
 */
export const DraftingKind = needsPlugin.thing("drafting", {
	version: 1,
	state: { ready: bool() },
	ticks: { use: { label: messages.message("tickDraft"), for: "agents", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** The message that gives the drafting chat its conversations: what the transcript shows of it. */
export const BatchEntry = needsPlugin.entry<{ readonly count: number }>("batch");

/** The message that gives the learning chat what he rejected and changed. */
export const LessonsEntry = needsPlugin.entry<{ readonly count: number }>("lessons-task");

/** What makes a chat one that works on Content: its agent gets the tools for ideas and pictures from it. */
export const ContentKind = needsPlugin.thing("content-chat", {
	version: 1,
	state: { ready: bool() },
	ticks: { use: { label: messages.message("tickContent"), for: "agents", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/**
 * The messages that begin a Content chat, by the work it is for: `ideas` to look and write, `pictures` to draw and to
 * write a rule. Two kinds, as the lock goes by the kind alone.
 */
export const CONTENT_ENTRIES = {
	ideas: needsPlugin.entry<{ readonly count: number }>("ideas-task"),
	pictures: needsPlugin.entry<{ readonly count: number }>("pictures-task"),
} as const;
