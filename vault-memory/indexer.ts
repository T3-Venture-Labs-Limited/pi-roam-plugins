// The index's process from the server's side: started with the server, started again after a crash (later and later), and
// gone with its owner. Every request has a time limit, so a drive that hangs is this process's trouble alone.

import { type ChildProcess, fork } from "node:child_process";
import { firstMs } from "./env.ts";

/** A passage of a document. */
export type Passage = {
	readonly path: string;
	readonly first: number;
	readonly last: number;
	readonly head: string;
	readonly body: string;
	/** The document's own date, `""`: it has none. */
	readonly dated: string;
};

/** When a passage was written, and how that is known: in its text, from git, the document's date, or only its file. */
export type PassageDate = { readonly date: string; readonly known: "text" | "git" | "document" | "file" };

/** How the index stands. */
export type IndexState = {
	readonly documents: number;
	/** Rounds done since the start. */
	readonly rounds: number;
	readonly looked: number;
	readonly tookMs: number;
	readonly trouble: string;
};

type Message =
	| { readonly kind: "done"; readonly id: number; readonly value: unknown }
	| { readonly kind: "failed"; readonly id: number; readonly message: string }
	| { readonly kind: "state"; readonly state: IndexState };

type Waiting = { readonly done: (value: unknown) => void; readonly failed: (error: Error) => void };

export class Indexer {
	readonly #entry: string;
	readonly #file: string;
	#child: ChildProcess | undefined;
	readonly #waiting = new Map<number, Waiting>();
	#next = 0;
	#crashes = 0;
	#again: ReturnType<typeof setTimeout> | undefined;
	#closed = false;
	#told: { readonly roots: readonly string[]; readonly skip: readonly string[] } = { roots: [], skip: [] };
	state: IndexState = { documents: 0, rounds: 0, looked: 0, tookMs: 0, trouble: "" };

	/** `entry`: `indexer/main.mjs`; `file`: its database. */
	constructor(entry: string, file: string) {
		this.#entry = entry;
		this.#file = file;
		this.#start();
	}

	/** Its process now. */
	get pid(): number | undefined {
		return this.#child?.pid;
	}

	/** The folders to read and those to leave out, full paths; told again only when they changed. */
	read(roots: readonly string[], skip: readonly string[]): void {
		if (JSON.stringify([roots, skip]) === JSON.stringify([this.#told.roots, this.#told.skip])) return;
		this.#told = { roots, skip };
		this.#child?.send({ kind: "roots", roots, skip });
	}

	search(words: readonly string[], within: readonly string[], limit: number, ms: number): Promise<readonly Passage[]> {
		return this.#ask({ kind: "search", words, within, limit }, ms) as Promise<readonly Passage[]>;
	}

	/** When `passages` were written, by the lines that hold most of `words`. */
	dates(passages: readonly Passage[], words: readonly string[], ms: number): Promise<readonly PassageDate[]> {
		return this.#ask({ kind: "date", passages, words }, ms) as Promise<readonly PassageDate[]>;
	}

	/** Where `paths` lead; itself for one that isn't there. */
	led(paths: readonly string[], ms: number): Promise<readonly string[]> {
		return this.#ask({ kind: "led", paths }, ms) as Promise<readonly string[]>;
	}

	/** Goes through all folders now. */
	round(ms: number): Promise<IndexState> {
		return this.#ask({ kind: "round" }, ms) as Promise<IndexState>;
	}

	close(): void {
		this.#closed = true;
		clearTimeout(this.#again);
		this.#child?.kill("SIGKILL");
	}

	#start(): void {
		const child = fork(this.#entry, [this.#file, String(this.#crashes === 0 ? firstMs() : 60_000)], {
			// It needs about 100 MB: past this something is wrong, and it ends alone instead of taking the machine along.
			execArgv: ["--disable-warning=ExperimentalWarning", "--max-old-space-size=256"],
			stdio: ["ignore", "ignore", "inherit", "ipc"],
			// More threads for files: a few that hang on a drive don't take them all.
			env: { PATH: process.env.PATH, HOME: process.env.HOME, UV_THREADPOOL_SIZE: "32" },
		});
		this.#child = child;
		child.on("message", (message: Message) => {
			if (message.kind === "state") {
				this.state = message.state;
				if (message.state.rounds > 0) this.#crashes = 0;
				return;
			}
			const waiting = this.#waiting.get(message.id);
			this.#waiting.delete(message.id);
			if (message.kind === "done") waiting?.done(message.value);
			else waiting?.failed(new Error(message.message));
		});
		child.on("error", () => {});
		child.once("exit", () => {
			for (const { failed } of this.#waiting.values()) failed(new Error("The index stopped."));
			this.#waiting.clear();
			if (this.#closed) return;
			this.#crashes += 1;
			this.#again = setTimeout(() => this.#start(), Math.min(60_000, 1_000 * 2 ** this.#crashes));
			this.#again.unref();
		});
		if (this.#told.roots.length > 0) child.send({ kind: "roots", ...this.#told });
	}

	#ask(message: object, ms: number): Promise<unknown> {
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			const child = this.#child;
			if (child?.connected !== true) return reject(new Error("The index is starting."));
			const timer = setTimeout(() => end(() => reject(new Error("The index took too long."))), ms);
			const end = (how: () => void) => {
				clearTimeout(timer);
				this.#waiting.delete(id);
				how();
			};
			this.#waiting.set(id, {
				done: (value) => end(() => resolve(value)),
				failed: (error) => end(() => reject(error)),
			});
			child.send({ ...message, id });
		});
	}
}
