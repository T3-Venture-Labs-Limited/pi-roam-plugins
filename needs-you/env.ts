// What the plugin reads outside Pi: programs, files, an address and the clock, each at its usual place unless the
// environment names another. Tests and throwaway Pis name fakes, so they never reach his accounts. Read at each use.

import { readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { REPLY_RULES } from "./profile.ts";

/** The variables naming a fake. */
export const FAKES = {
	/** Beeper's address, `http://127.0.0.1:23373`. */
	beeper: "NEEDS_YOU_BEEPER_URL",
	/** The program `composio`, a full path. */
	composio: "NEEDS_YOU_COMPOSIO",
	/** The program `fnox`, a full path. */
	fnox: "NEEDS_YOU_FNOX",
	/** The file with his rules for replies. */
	rules: "NEEDS_YOU_RULES",
	/** A JSON file `{ "now": <epoch ms>, "zone": <time zone> }` instead of the clock, either left out. */
	clock: "NEEDS_YOU_CLOCK",
	/** The programs `parallel-cli` and `treg`, full paths. */
	parallel: "NEEDS_YOU_PARALLEL",
	treg: "NEEDS_YOU_TREG",
	/** The folder his home is taken for, for the files of Content: the Playbooks, the logs, the pictures, the brand kit. */
	home: "NEEDS_YOU_HOME",
	/** How often the clock is looked at, in ms: a test doesn't wait half a minute. */
	look: "NEEDS_YOU_LOOK_MS",
} as const;

const from = (name: string, usual: string): string => process.env[name] || usual;

export const beeperUrl = (): string => from(FAKES.beeper, "http://127.0.0.1:23373");
/** Full paths: a service started with the desktop has fewer places to look for programs. */
export const composioPath = (): string => from(FAKES.composio, join(homedir(), ".composio", "composio"));
export const fnoxPath = (): string => from(FAKES.fnox, join(homedir(), ".local", "bin", "fnox"));
export const rulesPath = (): string => from(FAKES.rules, join(homedir(), ...REPLY_RULES));

export const parallelPath = (): string => from(FAKES.parallel, join(homedir(), ".local", "bin", "parallel-cli"));
export const tregPath = (): string => from(FAKES.treg, join(homedir(), ".local", "bin", "treg"));
/** The home folder for Content's files. */
export const contentHome = (): string => from(FAKES.home, homedir());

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
 * The laptop's time zone now, from the system's own setting: a running program keeps the zone it started with, also
 * after he travelled.
 */
export function timeZone(): string {
	const fake = fakeClock().zone;
	if (fake !== undefined) return fake;
	try {
		const zone = readlinkSync("/etc/localtime").split("/zoneinfo/")[1];
		if (zone !== undefined && Intl.supportedValuesOf("timeZone").includes(zone)) return zone;
	} catch {
		// No link there: what this program knows.
	}
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
