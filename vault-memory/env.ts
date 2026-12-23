// What the plugin reads outside Pi: the notes, his home folder, fnox and Jev's address, each at its usual place unless
// the environment names another. Tests and throwaway Pis name fakes, so they never reach his notes or his accounts.
// Read at each use.

import { homedir } from "node:os";
import { join } from "node:path";
import { VAULT } from "./profile.ts";

/** The variables naming a fake. */
export const FAKES = {
	/** The home folder that `~` in a note means. */
	home: "VAULT_MEMORY_HOME",
	/** The vault, a full path. */
	vault: "VAULT_MEMORY_VAULT",
	/** The program `fnox`, a full path. */
	fnox: "VAULT_MEMORY_FNOX",
	/** Jev's address. */
	jev: "VAULT_MEMORY_JEV_URL",
	/** How long a chat waits for what it is told, in ms. */
	tell: "VAULT_MEMORY_TELL_MS",
	/** How long a note must be left alone before a change from outside counts as made, in ms. */
	quiet: "VAULT_MEMORY_QUIET_MS",
	/** How long after a start the documents are first read, in ms: a test doesn't wait. */
	first: "VAULT_MEMORY_FIRST_MS",
} as const;

const from = (name: string, usual: string): string => process.env[name] || usual;

export const homeDir = (): string => from(FAKES.home, homedir());
export const vaultDir = (): string => from(FAKES.vault, join(homeDir(), ...VAULT));
/** The folder with the notes. */
export const notesDir = (): string => join(vaultDir(), "Memory");
/** A full path: a service started with the desktop has fewer places to look for programs. */
export const fnoxPath = (): string => from(FAKES.fnox, join(homedir(), ".local", "bin", "fnox"));
export const jevUrl = (): string => from(FAKES.jev, "https://openrouter.ai/api/alpha/decisions");
export const tellMs = (): number => Number(from(FAKES.tell, "5000"));
export const quietMs = (): number => Number(from(FAKES.quiet, "60000"));
export const firstMs = (): number => Number(from(FAKES.first, "20000"));
