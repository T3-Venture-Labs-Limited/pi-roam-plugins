// Runs the program fnox: never through a shell, a value only on its standard input, with a time limit, in an empty
// folder so that no `fnox.toml` of a project is picked up. Its error text stays here: only what kind of failure it was
// goes on.

import { spawn } from "node:child_process";
import { PROFILE } from "./names.ts";
import { trouble } from "./trouble.ts";

/** How long fnox gets: a locked keyring can leave it waiting for good. */
const LIMIT_MS = 20_000;

/** The most of an answer kept, in bytes: more than the largest value. */
const ANSWER_MAX = 1024 * 1024;

export type FnoxCall = {
	/** The config to use, a full path: with it, fnox reads no project's config. */
	readonly config: string;
	/** An empty folder to run in. */
	readonly folder: string;
	readonly args: readonly string[];
	/** Written to its standard input. */
	readonly input?: string;
	/** The folder that holds the global config for this call, for a write to a copy. */
	readonly configFolder?: string;
	readonly limit?: number;
	readonly signal?: AbortSignal;
};

/** Runs fnox on the profile and answers what it printed; a failure as a `trouble`. */
export async function runFnox({ config, folder, args, input, configFolder, limit, signal }: FnoxCall): Promise<string> {
	signal?.throwIfAborted();
	const child = spawn(
		"fnox",
		["--non-interactive", "--no-daemon", "--no-color", "-c", config, "-P", PROFILE, ...args],
		{
			cwd: folder,
			env: environment(configFolder),
			stdio: ["pipe", "pipe", "pipe"],
		},
	);
	const out: Buffer[] = [];
	let size = 0;
	let errors = "";
	let late = false;
	child.stdout.on("data", (chunk: Buffer) => {
		size += chunk.length;
		if (size <= ANSWER_MAX) out.push(chunk);
	});
	child.stderr.on("data", (chunk: Buffer) => {
		if (errors.length < 16_384) errors += chunk.toString("utf8");
	});
	// fnox may end before it read everything (a refused name): that is its answer's to say, not the pipe's.
	child.stdin.on("error", () => {});
	child.stdin.end(input ?? "");
	const stop = () => void child.kill("SIGKILL");
	const timer = setTimeout(() => {
		late = true;
		stop();
	}, limit ?? LIMIT_MS);
	signal?.addEventListener("abort", stop, { once: true });
	try {
		const code = await new Promise<number | null>((done, failed) => {
			child.once("error", failed);
			child.once("close", done);
		});
		signal?.throwIfAborted();
		if (late) throw trouble("slow");
		if (code !== 0 || size > ANSWER_MAX) throw trouble(kindOf(errors));
		return Buffer.concat(out).toString("utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") throw trouble("no-fnox");
		throw error;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", stop);
	}
}

/** The server's environment without what would send fnox to another profile, config or shell session. */
function environment(configFolder: string | undefined): NodeJS.ProcessEnv {
	const env = { ...process.env };
	for (const name of Object.keys(env))
		if (/^(__FNOX_|FNOX_(PROFILE|SHELL|IF_MISSING|NO_DEFAULTS|DAEMON|EXEC_REDACT|PROXY))/.test(name))
			delete env[name];
	if (configFolder !== undefined) env.FNOX_CONFIG_DIR = configFolder;
	return env;
}

/** What kind of failure fnox's error text tells of. */
function kindOf(errors: string): "locked" | "undecryptable" | "failed" {
	if (/keychain|keyring|secret.?service|dbus|d-bus|is locked/i.test(errors)) return "locked";
	return /decrypt|identity|no matching keys/i.test(errors) ? "undecryptable" : "failed";
}
