// What a place can switch of the memory: one thing in Pi, and one more at a place that wants it otherwise. Data only:
// every facet imports it. The notes themselves are in no thing: a role here gives nobody a line of them.

import { admin, bool } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { vaultPlugin } from "./plugin.ts";

/**
 * `notes`: the notes and the lines that fit are in the chats, and agents save and forget lines when he says so. `documents`:
 * agents can look up his documents. These names are in what Pi stores: another one needs a new version of both the kind and
 * its value.
 */
export const VAULT_SWITCHES = ["notes", "documents"] as const;

/** One switch (see `VAULT_SWITCHES`). */
export type VaultSwitch = (typeof VAULT_SWITCHES)[number];

/** The Memory page, one for the Pi. It says nothing of what is remembered: that is the owner's object (`own.ts`). */
export const MemoryPage = vaultPlugin.thing("page", {
	version: 1,
	state: { ready: bool() },
	ticks: { read: { label: messages.message("tickRead"), for: "people", gives: ["ready"], atLeast: admin } },
	seed: { name: "Memory", input: {} },
});

/** Its view, beside the sidebar. */
export const MemoryView = vaultPlugin.view("memory");

/** The page itself, wherever it is: what the sidebar's button leads to. */
export const Pages = vaultPlugin.selection("pages", {
	kinds: [MemoryPage],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The switches over what a place's agents get. */
export const VaultToolsKind = vaultPlugin.thing("tools", toolSwitches(VAULT_SWITCHES, "Memory from Obsidian"));
