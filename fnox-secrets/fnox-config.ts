// fnox's global config, read here and never edited here: where it is, what the profile holds, and whether one config
// differs from another by exactly the change that was meant. Values in it are fnox's ciphertext; nothing decrypts them.

import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse } from "smol-toml";
import { PROFILE } from "./names.ts";
import { trouble } from "./trouble.ts";

/** A secret as the lists show it. */
export type SecretRow = { readonly name: string; readonly description: string };

type Table = Record<string, unknown>;

/** The config as read once: its text, what it says, the file behind the link and that file's permissions. */
export type Config = {
	readonly path: string;
	readonly target: string;
	readonly mode: number;
	readonly text: string;
	readonly data: Table;
};

/** How long a config that is empty or doesn't parse is read again: fnox in a terminal empties the file to rewrite it. */
const SETTLE_MS = 1000;

/** fnox's global config on this machine, by the rules fnox itself follows. */
export function configPath(env: NodeJS.ProcessEnv = process.env): string {
	const folder = env.FNOX_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), ".config"), "fnox");
	return join(folder, "config.toml");
}

/** Reads the config, waiting out a write in progress. */
export async function readConfig(path: string): Promise<Config> {
	const until = Date.now() + SETTLE_MS;
	for (;;) {
		const read = await readOnce(path);
		if (read !== undefined) return read;
		if (Date.now() > until) throw trouble("unreadable");
		await new Promise((done) => setTimeout(done, 50));
	}
}

/** The config now; `undefined` for one that is empty, cut off or changing. */
async function readOnce(path: string): Promise<Config | undefined> {
	let target: string;
	let mode: number;
	let size: number;
	let text: string;
	try {
		target = await realpath(path);
		text = await readFile(target, "utf8");
		({ mode, size } = await stat(target));
	} catch (error) {
		throw trouble((error as NodeJS.ErrnoException).code === "ENOENT" ? "no-config" : "unreadable");
	}
	if (text.trim() === "" || size !== Buffer.byteLength(text)) return undefined;
	try {
		return { path, target, mode: mode & 0o777, text, data: parse(text) as Table };
	} catch {
		return undefined;
	}
}

/** A table's `key`, when that is a table. */
function tableIn(table: Table | undefined, key: string): Table | undefined {
	const value = table?.[key];
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Table) : undefined;
}

/** The profile's secrets as the config writes them; none when there is no profile yet. */
function entriesOf(data: Table): Table {
	return tableIn(tableIn(tableIn(data, "profiles"), PROFILE), "secrets") ?? {};
}

/** The profile's secrets, by name. */
export function secretsOf({ data }: Pick<Config, "data">): SecretRow[] {
	return Object.entries(entriesOf(data))
		.map(([name, entry]) => {
			const description = typeof entry === "object" && entry !== null ? (entry as Table).description : undefined;
			return { name, description: typeof description === "string" ? description : "" };
		})
		.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** What a change was meant to do to one secret. `value`: what must not stand in the file as it is. */
export type Meant =
	| { readonly kind: "save"; readonly name: string; readonly value: string; readonly description: string }
	| { readonly kind: "describe"; readonly name: string; readonly description: string }
	| { readonly kind: "remove"; readonly name: string };

/**
 * Whether `after` is `before` with exactly the change `meant`: `undefined` when it is, else what is wrong. Everything
 * but the one secret must be equal, so a file fnox cut off or wrote over somebody's change is never put in place.
 */
export function wrongWith(before: Table, after: Table, meant: Meant): "not-saved" | "not-encrypted" | undefined {
	const { name } = meant;
	if (!isDeepStrictEqual(without(before, name), without(after, name))) return "not-saved";
	const old = entriesOf(before)[name];
	const now = entriesOf(after)[name];
	if (meant.kind === "remove") return now === undefined ? undefined : "not-saved";
	if (typeof now !== "object" || now === null) return meant.kind === "save" ? "not-encrypted" : "not-saved";
	const entry = now as Table;
	if ((entry.description ?? "") !== meant.description) return "not-saved";
	if (meant.kind === "describe") return sameValue(old, entry) ? undefined : "not-saved";
	if (typeof entry.provider !== "string" || typeof entry.value !== "string") return "not-encrypted";
	if (entry.value === meant.value || entry.default === meant.value) return "not-encrypted";
	// Encrypting the same value again gives another ciphertext: an equal one is the old entry, still there.
	return typeof old === "object" && old !== null && (old as Table).value === entry.value ? "not-saved" : undefined;
}

/** Whether two entries hold the same value, whatever their descriptions. */
function sameValue(a: unknown, b: Table): boolean {
	if (typeof a !== "object" || a === null) return false;
	const { description: _a, ...left } = a as Table;
	const { description: _b, ...right } = b;
	return isDeepStrictEqual(left, right);
}

/** `data` without the secret `name`, and without the profile's tables where nothing else is in them. */
function without(data: Table, name: string): Table {
	const { profiles: _profiles, ...rest } = data;
	const profiles = { ...tableIn(data, "profiles") };
	const profile = { ...tableIn(profiles, PROFILE) };
	const { [name]: _gone, ...secrets } = entriesOf(data);
	delete profile.secrets;
	if (Object.keys(secrets).length > 0) profile.secrets = secrets;
	delete profiles[PROFILE];
	if (Object.keys(profile).length > 0) profiles[PROFILE] = profile;
	return Object.keys(profiles).length > 0 ? { ...rest, profiles } : rest;
}
