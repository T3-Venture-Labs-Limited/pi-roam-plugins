// Programs run on a project's machine to read it: `openspec` and `git`, never through a shell, with a time limit, no
// telemetry, no prompts, no color, their output kept to a bound.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

/** What a program answered. */
export type Output = { readonly exitCode: number; readonly stdout: string; readonly stderr: string };

const TIMEOUT_MS = 20_000;

/** The most output kept, in characters. */
const OUTPUT_MAX = 4 * 1024 * 1024;

const ENV: Record<string, string> = {
	OPENSPEC_TELEMETRY: "0",
	DO_NOT_TRACK: "1",
	NO_COLOR: "1",
	GIT_OPTIONAL_LOCKS: "0",
	GIT_TERMINAL_PROMPT: "0",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};

/** Runs `argv` in `cwd`; `undefined` when the program isn't installed there. */
export async function run(
	env: ExecutionEnv,
	argv: readonly string[],
	cwd: string,
	context: Context,
): Promise<Output | undefined> {
	let stdout = "";
	let stderr = "";
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: TIMEOUT_MS,
			env: ENV,
			onOutput: (text, _context, info) => {
				if (info.stream === "stderr") stderr = (stderr + text).slice(0, 4096);
				else if (stdout.length < OUTPUT_MAX) stdout += text;
			},
		},
		context,
	);
	if (result.ok) return { exitCode: result.value.exitCode, stdout, stderr };
	context.abortSignal?.throwIfAborted();
	if (result.error.code === "spawn_error") return undefined;
	const why = result.error.code === "timeout" ? "it took too long" : result.error.message;
	throw invalid("args", `openspec: ${argv[0]} ${argv[1] ?? ""}: ${why}`);
}

/** Runs git with `args` in `cwd`, no program of the repository's choosing with it; its output, none when it fails. */
export async function git(
	env: ExecutionEnv,
	args: readonly string[],
	cwd: string,
	context: Context,
): Promise<string | undefined> {
	const out = await run(env, ["git", "-c", "core.fsmonitor=false", ...args], cwd, context);
	return out?.exitCode === 0 ? out.stdout : undefined;
}

/** Runs `openspec` with `args` in `cwd` and reads the JSON it prints (also when it exits with an error, saying why). */
export async function openspec(
	env: ExecutionEnv,
	args: readonly string[],
	cwd: string,
	context: Context,
): Promise<{ readonly kind: "json"; readonly value: unknown } | { readonly kind: "noCli" }> {
	const out = await run(env, ["openspec", ...args], cwd, context);
	if (out === undefined) return { kind: "noCli" };
	const start = out.stdout.indexOf("{");
	if (start >= 0)
		try {
			return { kind: "json", value: JSON.parse(out.stdout.slice(start)) };
		} catch {
			// Not JSON after all: said below.
		}
	throw invalid(
		"args",
		`openspec ${args[0] ?? ""}: ${(out.stderr || out.stdout).trim().split("\n")[0] ?? "no answer"}`,
	);
}

/** Runs `one` on each of `items`, `limit` at a time; the answers in order. */
export async function each<T, R>(items: readonly T[], limit: number, one: (item: T) => Promise<R>): Promise<R[]> {
	const answers = new Array<R>(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const at = next++;
			answers[at] = await one(items[at]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return answers;
}
