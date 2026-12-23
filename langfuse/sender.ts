// Empties the queue into Langfuse: the oldest first, a few megabytes at once. While Langfuse is away it waits, longer each
// time and a minute at most; nothing is lost and nobody waits for it.

import type { Langfuse } from "./langfuse.ts";
import { LangfuseError } from "./langfuse.ts";
import type { Queue, Score, Waiting } from "./queue.ts";

const AT_ONCE = 3 * 1024 * 1024;
const AGAIN_MS = 5_000;
const AGAIN_MAX = 60_000;

export class Sender {
	readonly #queue: Queue;
	readonly #langfuse: Langfuse;
	readonly #tell: () => void;
	#trouble = "";
	#fails = 0;
	#notBefore = 0;

	/** `tell` is called when something it says changed. */
	constructor(queue: Queue, langfuse: Langfuse, tell: () => void) {
		this.#queue = queue;
		this.#langfuse = langfuse;
		this.#tell = tell;
	}

	/** What keeps things from Langfuse, in plain words; `""`: nothing. */
	get trouble(): string {
		return this.#trouble;
	}

	/** Sends what waits, until nothing does or Langfuse is away; `now`: also when it was away a moment ago. */
	async empty(signal: AbortSignal, now = false): Promise<void> {
		if (!now && Date.now() < this.#notBefore) return;
		for (let next = this.#queue.next(AT_ONCE); next.length > 0; next = this.#queue.next(AT_ONCE)) {
			signal.throwIfAborted();
			try {
				await this.#send(next, signal);
				this.#set("");
			} catch (error) {
				signal.throwIfAborted();
				this.#fails += 1;
				this.#notBefore = Date.now() + Math.min(AGAIN_MS * 2 ** (this.#fails - 1), AGAIN_MAX);
				this.#set(error instanceof LangfuseError ? error.message : "Sending to Langfuse failed.");
				return;
			}
		}
		if (this.#trouble !== "") this.#set("");
	}

	async #send(next: readonly Waiting[], signal: AbortSignal): Promise<void> {
		const spans = next
			.filter(({ kind }) => kind === "spans")
			.map(({ file }) => ({ file, body: this.#queue.read(file) }));
		if (spans.length > 0) {
			try {
				await this.#langfuse.spans(
					spans.map(({ body }) => body),
					signal,
				);
			} catch (error) {
				// One of them isn't taken: found by sending each on its own, and left out.
				if (!(error instanceof LangfuseError && error.refused)) throw error;
				for (const { file, body } of spans) {
					try {
						await this.#langfuse.spans([body], signal);
					} catch (alone) {
						if (!(alone instanceof LangfuseError && alone.refused)) throw alone;
						this.#queue.giveUp(file);
					}
				}
			}
			for (const { file, body } of spans) this.#queue.remove(file, body);
		}
		for (const { file, kind } of next) {
			if (kind !== "score") continue;
			const body = this.#queue.read(file);
			// Written by our own queue.
			try {
				await this.#langfuse.score(JSON.parse(body) as Score, signal);
				this.#queue.remove(file, body);
			} catch (error) {
				if (!(error instanceof LangfuseError && error.refused)) throw error;
				this.#queue.giveUp(file);
			}
		}
		this.#tell();
	}

	#set(trouble: string): void {
		if (trouble === "") {
			this.#fails = 0;
			this.#notBefore = 0;
		}
		if (trouble === this.#trouble) return;
		this.#trouble = trouble;
		this.#tell();
	}
}
