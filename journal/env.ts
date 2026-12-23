// What the plugin reads outside Pi: his vault, the clock with its time zone, and the program for notifications, each at
// its usual place unless the environment names another. Tests and throwaway Pis name made-up ones, so they never touch
// his notes. Read at each use.

import { readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { VAULT } from "./profile.ts";

/** The variables naming a fake. */
export const FAKES = {
	/** The vault's folder. */
	vault: "JOURNAL_VAULT",
	/** A JSON file `{ "now": <epoch ms>, "zone": <time zone> }` instead of the clock, either left out. */
	clock: "JOURNAL_CLOCK",
	/** How often the clock is looked at, in ms: a test doesn't wait half a minute. */
	look: "JOURNAL_LOOK_MS",
	/** The program called for a notification, a full path. */
	notify: "JOURNAL_NOTIFY",
} as const;

const from = (name: string, usual: string): string => process.env[name] || usual;

/**
 * His vault, unless a fake is named. Under a test there is no such default: a write left over after a test took its fake
 * away must fail, not reach his notes.
 */
function vaultDir(): string {
	if (!process.env[FAKES.vault] && process.env.NODE_TEST_CONTEXT !== undefined)
		throw new Error("journal: a test names no vault");
	return from(FAKES.vault, join(homedir(), ...VAULT));
}
/** The folder with a note for each day, and the lists of stories and exercises. */
export const journalDir = (): string => join(vaultDir(), "Journal");
/** What a new day's note is made from. */
export const templatePath = (): string => join(vaultDir(), "Templates", "Daily Template.md");
export const notifyPath = (): string => from(FAKES.notify, "notify-send");
/** How often the clock is looked at. */
export const lookMs = (): number => Number(from(FAKES.look, "30000"));

/** The clock's file as a fake gives it; empty without one. */
function fakeClock(): { readonly now?: number; readonly zone?: string } {
	const file = process.env[FAKES.clock];
	if (!file) return {};
	try {
		// Written by the tests alone.
		return JSON.parse(readFileSync(file, "utf8")) as { now?: number; zone?: string };
	} catch {
		return {};
	}
}

/** Now, in epoch ms. */
export const now = (): number => fakeClock().now ?? Date.now();

/**
 * This computer's time zone now, from the system's own setting: a running program keeps the zone it started with, also
 * after he travelled.
 */
export function timeZone(): string {
	const fake = fakeClock().zone;
	if (fake !== undefined) return fake;
	try {
		const zone = readlinkSync("/etc/localtime").split("/zoneinfo/")[1];
		if (zone !== undefined) return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
	} catch {
		// No link there, or a zone nobody knows: what this program knows.
	}
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
