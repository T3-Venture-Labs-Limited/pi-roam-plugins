// Jev, a small model that only judges: it gives a number for each question about a text and writes nothing itself. It is
// asked through OpenRouter, at TypeSafe alone, with storage and training refused. Everything sent is masked first
// (`masking.ts`). The key is read from fnox when it is needed and is only held in memory.

import { homedir } from "node:os";
import { fnoxPath, jevUrl } from "./env.ts";
import { masked } from "./masking.ts";
import { run } from "./run.ts";

const MODEL = "typesafe/jev-1.14";
/** The name of the key in Secrets. */
export const KEY = "OPENROUTER_API_KEY";
const KEY_MS = 10_000;
/** After this many failures in a row nothing is asked for a while, so no message waits for a service that is down. */
const FAILURES = 3;
const PAUSE_MS = 5 * 60_000;

/** Why Jev gave no answer, in plain words that hold nothing of what was asked. */
export class JevError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "JevError";
	}
}

/** A question: whether something holds (0 to 1), or which of the steps fits (0 to the last one's number). */
export type Question = { readonly ask: string; readonly yes: string; readonly no: string } | ScaleQuestion;
type ScaleQuestion = { readonly ask: string; readonly steps: readonly string[] };

export class Jev {
	#key: Promise<string> | undefined;
	#failures = 0;
	#pausedUntil = 0;
	#trouble = "";
	/** The lookups that failed already: one of several questions side by side counts once. */
	readonly #failed = new WeakSet<AbortSignal>();

	/** What went wrong last, in plain words; `""`: the last question was answered. */
	get trouble(): string {
		return this.#trouble;
	}

	/** Whether it is asked at all now. */
	get paused(): boolean {
		return Date.now() < this.#pausedUntil;
	}

	/** Answers `questions` about `state`, by their names. Questions of one lookup share its `signal`. */
	async ask(
		state: Readonly<Record<string, unknown>>,
		questions: ReadonlyMap<string, Question>,
		signal: AbortSignal,
	): Promise<ReadonlyMap<string, number>> {
		if (this.paused) throw new JevError(this.#trouble);
		try {
			const answers = await this.#send(state, questions, signal);
			this.#failures = 0;
			this.#trouble = "";
			return answers;
		} catch (error) {
			const why =
				error instanceof JevError
					? error
					: new JevError(signal.aborted ? "Jev took too long to answer." : "Jev could not be reached.");
			this.#trouble = why.message;
			if (this.#failed.has(signal)) throw why;
			this.#failed.add(signal);
			this.#failures += 1;
			if (this.#failures >= FAILURES) {
				this.#failures = 0;
				this.#pausedUntil = Date.now() + PAUSE_MS;
			}
			throw why;
		}
	}

	async #send(
		state: Readonly<Record<string, unknown>>,
		questions: ReadonlyMap<string, Question>,
		signal: AbortSignal,
	): Promise<ReadonlyMap<string, number>> {
		const key = await this.#readKey(signal);
		const response = await fetch(jevUrl(), {
			method: "POST",
			signal,
			redirect: "error",
			headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
			body: JSON.stringify({
				model: MODEL,
				state: maskedDeep(state),
				questions: Object.fromEntries([...questions].map(([name, question]) => [name, asSent(question)])),
				provider: { only: ["typesafe"], allow_fallbacks: false, data_collection: "deny", zdr: true },
			}),
		});
		if (!response.ok) {
			await response.body?.cancel();
			if (response.status === 401 || response.status === 403) {
				// A replaced key is read again with the next question.
				this.#key = undefined;
				throw new JevError(`OpenRouter refused the key ${KEY} in Secrets.`);
			}
			if (response.status === 402) throw new JevError("The OpenRouter key has no credit left.");
			throw new JevError(`OpenRouter answered with an error (${response.status}).`);
		}
		const { answers } = (await response.json()) as { answers?: Record<string, { noul?: unknown; score?: unknown }> };
		const numbers = new Map<string, number>();
		for (const name of questions.keys()) {
			const value = answers?.[name]?.noul ?? answers?.[name]?.score;
			if (typeof value !== "number") throw new JevError("Jev's answer could not be read.");
			numbers.set(name, value);
		}
		return numbers;
	}

	#readKey(signal: AbortSignal): Promise<string> {
		this.#key ??= readKey().catch((error: unknown) => {
			this.#key = undefined;
			throw error;
		});
		// The key goes on being read for the next question when this one is given up.
		return new Promise((resolve, reject) => {
			const stop = () => reject(signal.reason);
			if (signal.aborted) return stop();
			signal.addEventListener("abort", stop, { once: true });
			this.#key!.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
		});
	}
}

async function readKey(): Promise<string> {
	const missing = new JevError(`There is no ${KEY} in Secrets, or it can't be read.`);
	let value = "";
	try {
		const ran = await run(
			fnoxPath(),
			["--non-interactive", "--no-daemon", "--no-color", "-P", "pi-roam", "--no-defaults", "get", KEY],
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

const asSent = (question: Question): object =>
	"steps" in question
		? { type: "score", instructions: question.ask, criteria: question.steps }
		: { type: "noul", instructions: question.ask, criteria: { true: question.yes, false: question.no } };

function maskedDeep(value: unknown): unknown {
	if (typeof value === "string") return masked(value);
	if (Array.isArray(value)) return value.map(maskedDeep);
	if (value !== null && typeof value === "object")
		return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, maskedDeep(each)]));
	return value;
}
