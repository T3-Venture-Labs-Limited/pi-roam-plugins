// The plugin's keys, from the profile `pi-roam` in fnox, where he keeps them with the Secrets plugin. Read when first
// needed, held in memory alone, and read again once one was refused.

import { homedir } from "node:os";
import { fnoxPath } from "./env.ts";
import { run } from "./run.ts";

export const PUBLIC_KEY = "LANGFUSE_PI_ROAM_PUBLIC_KEY";
export const SECRET_KEY = "LANGFUSE_PI_ROAM_SECRET_KEY";
export const JEV_KEY = "OPENROUTER_API_KEY";

const KEY_MS = 10_000;

/** A key that isn't there or can't be read, in plain words. */
export class KeyError extends Error {}

export class Keys {
	readonly #held = new Map<string, Promise<string>>();

	get(name: string): Promise<string> {
		const held = this.#held.get(name) ?? read(name);
		this.#held.set(name, held);
		held.catch(() => this.forget(name));
		return held;
	}

	/** `name` was refused: it is read again at its next use. */
	forget(name: string): void {
		this.#held.delete(name);
	}
}

async function read(name: string): Promise<string> {
	const missing = new KeyError(`There is no ${name} in Secrets, or it can't be read.`);
	let value = "";
	try {
		const ran = await run(
			fnoxPath(),
			["--non-interactive", "--no-daemon", "--no-color", "-P", "pi-roam", "--no-defaults", "get", name],
			// Away from any project's own fnox.toml.
			{ signal: AbortSignal.timeout(KEY_MS), timeoutMs: KEY_MS, cwd: homedir(), maxBytes: 100_000 },
		);
		if (ran.code === 0) value = ran.stdout.trim();
	} catch {
		throw missing;
	}
	if (value === "" || /\s/.test(value)) throw missing;
	return value;
}
