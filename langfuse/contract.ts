// What the plugin declares for others: the page Langfuse, a thing at the top of Pi; the switch that leaves a place
// unrecorded; and what gives the weekly run's agents the runs to read. Data only: a role on any of them gives nobody a
// number or a word of a run, those are the owner's objects (`own.ts`).

import { bool, obj, viewer } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { langfusePlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages };

/** What the page and the switch are called; before 23 December 2026 "Agent health". */
export const NAME = "Langfuse";
export const OLD_NAME = "Agent health";

/** The page. Made by the plugin alone, once. */
export const HealthPage = langfusePlugin.thing("page", {
	version: 1,
	state: { ready: bool() },
	ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** `record`: the runs here go to Langfuse. */
export const RECORD_SWITCHES = ["record"] as const;

/** The switch over what is recorded, one in Pi and one more at a place that wants it otherwise. */
export const RecordKind = langfusePlugin.thing("tools", toolSwitches(RECORD_SWITCHES, NAME));

/**
 * What lets a place's agents read every run: made by the plugin alone, in the workspace of the weekly run. Nowhere else
 * do agents have its tools.
 */
export const ReaderKind = langfusePlugin.thing("reader", {
	version: 1,
	state: { ready: bool() },
	ticks: { use: { label: messages.message("tickUse"), for: "agents", gives: ["ready"], atLeast: viewer } },
	input: obj({}),
});

/** Where the page is, for its button. */
export const Pages = langfusePlugin.selection("pages", {
	kinds: [HealthPage],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Every live chat, in the order of their ids: what the catch-up walks. */
export const Chats = langfusePlugin.selection("chats", { kinds: [SessionWorkspace], depth: "everything", sort: [] });

/** Every project: where the weekly report's is looked for when a stop came while it was made. */
export const Projects = langfusePlugin.selection("projects", { kinds: [Project], depth: "everything", sort: [] });
