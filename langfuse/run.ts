// Runs one program by its full path with a list of arguments, never through a shell, for composio and fnox: what it
// gets over its input, a time limit, a cap on what it writes, and it is killed (with what it started) when either is
// passed or the signal aborts. A program's output can hold message text or keys, so no error here ever carries it.
// Also: the same small job for many things, a few at a time.

import { spawn } from "node:child_process";
import { basename, isAbsolute } from "node:path";

/** How a program ended by itself, with what it wrote. A code other than 0 is the caller's to read. */
export type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string };

export type RunOptions = {
	readonly signal: AbortSignal;
	/** How long it gets, in milliseconds. */
	readonly timeoutMs: number;
	/** Written to its input, which is then closed. */
	readonly input?: string;
	/** How much it may write on both outputs together, in bytes: 20 MB otherwise. */
	readonly maxBytes?: number;
	/** The folder it starts in. */
	readonly cwd?: string;
	/** Its environment: this program's own otherwise. */
	readonly env?: NodeJS.ProcessEnv;
};

/** A program that didn't end by itself. The message is a short reason without anything it wrote. */
export class RunError extends Error {
	readonly reason: "start" | "timeout" | "too-much" | "killed";
	constructor(reason: RunError["reason"], message: string) {
		super(message);
		this.name = "RunError";
		this.reason = reason;
	}
}

const MAX_BYTES = 20 * 1024 * 1024;

/** How long after a program ended its outputs may stay open, held by something it left running. */
const LINGER_MS = 1000;

/** Runs `program`. An aborted signal rejects with the signal's own reason. */
export function run(program: string, args: readonly string[], options: RunOptions): Promise<Ran> {
	const { signal, timeoutMs, input, maxBytes = MAX_BYTES, cwd, env } = options;
	const name = basename(program);
	return new Promise((resolve, reject) => {
		if (signal.aborted) {
			reject(signal.reason);
			return;
		}
		if (!isAbsolute(program)) {
			reject(new RunError("start", `${name} needs its full path`));
			return;
		}
		// A group of its own, so killing it also kills what it started.
		const child = spawn(program, [...args], {
			cwd,
			env,
			shell: false,
			detached: true,
			stdio: ["pipe", "pipe", "pipe"],
		});
		const out: Buffer[] = [];
		const errors: Buffer[] = [];
		let size = 0;
		let settled = false;
		let lingering: NodeJS.Timeout | undefined;
		const kill = (): void => {
			try {
				if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
			} catch {
				child.kill("SIGKILL");
			}
		};
		const settle = (done: () => void): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			clearTimeout(lingering);
			signal.removeEventListener("abort", onAbort);
			child.stdout.destroy();
			child.stderr.destroy();
			done();
		};
		const stop = (error: unknown): void => {
			kill();
			settle(() => reject(error));
		};
		const onAbort = (): void => stop(signal.reason);
		const timer = setTimeout(() => stop(new RunError("timeout", `${name} took too long`)), timeoutMs);
		signal.addEventListener("abort", onAbort, { once: true });
		const take =
			(into: Buffer[]) =>
			(chunk: Buffer): void => {
				size += chunk.length;
				if (size > maxBytes) stop(new RunError("too-much", `${name} wrote too much`));
				else into.push(chunk);
			};
		const end = (code: number | null): void =>
			settle(() => {
				if (code === null) reject(new RunError("killed", `${name} was stopped`));
				else resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(errors).toString() });
			});
		child.stdout.on("data", take(out));
		child.stderr.on("data", take(errors));
		child.on("error", () => settle(() => reject(new RunError("start", `${name} could not be started`))));
		child.on("exit", (code) => {
			lingering = setTimeout(() => end(code), LINGER_MS);
		});
		child.on("close", end);
		// A program that ends without reading its input is no error here.
		child.stdin.on("error", () => {});
		child.stdin.end(input ?? "");
	});
}

/** `job` for every item, at most `limit` at once. Every result, in the items' order, failed ones too. */
export async function eachOf<Item, Result>(
	items: readonly Item[],
	limit: number,
	job: (item: Item) => Promise<Result>,
): Promise<PromiseSettledResult<Result>[]> {
	const results: PromiseSettledResult<Result>[] = [];
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < items.length) {
			const index = next++;
			try {
				results[index] = { status: "fulfilled", value: await job(items[index] as Item) };
			} catch (reason) {
				results[index] = { status: "rejected", reason };
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}
