// What waits to go to Langfuse: files in the plugin's own folder, each whole or not there. A record's piece, a score, or
// that a score is taken back; the same one written again takes the older one's place. Texts in them are masked already.
// At most 500 MB wait: past that the oldest go, and the page says how many.

import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FULL = 500 * 1024 * 1024;

/** A score as Langfuse takes it; `value: null`: it is taken back. */
export type Score = {
	readonly id: string;
	readonly trace: string;
	readonly name: string;
	readonly value: string | number | null;
	readonly type: "NUMERIC" | "BOOLEAN" | "CATEGORICAL" | "TEXT";
	readonly comment?: string;
	/** The same for every version of the score: only then Langfuse replaces it. */
	readonly at: number;
	readonly metadata?: Readonly<Record<string, unknown>>;
};

export type Waiting = { readonly file: string; readonly kind: "spans" | "score"; readonly size: number };

export class Queue {
	readonly #dir: string;
	readonly #limit: number;
	readonly #files = new Map<string, number>();
	#size = 0;
	#dropped = 0;

	constructor(dir: string, limit = FULL) {
		this.#dir = dir;
		this.#limit = limit;
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const found = readdirSync(dir).flatMap((file) => {
			// A write that a stop cut off.
			if (file.endsWith(".new")) {
				rmSync(join(dir, file), { force: true });
				return [];
			}
			const { size, mtimeMs } = statSync(join(dir, file));
			return [{ file, size, mtimeMs }];
		});
		found.sort((a, b) => a.mtimeMs - b.mtimeMs);
		for (const { file, size } of found) {
			this.#files.set(file, size);
			this.#size += size;
		}
	}

	get waiting(): number {
		return this.#files.size;
	}
	/** How many were given up since the start. */
	get dropped(): number {
		return this.#dropped;
	}

	putSpans(trace: string, part: string, body: string): void {
		this.#put(`${trace}.${part}.spans`, body);
	}
	putScore(score: Score): void {
		this.#put(`${score.id}.score`, JSON.stringify(score));
	}

	/** The oldest that wait, `bytes` together at most and at least one. */
	next(bytes: number): Waiting[] {
		const out: Waiting[] = [];
		let size = 0;
		for (const [file, own] of this.#files) {
			if (out.length > 0 && size + own > bytes) break;
			out.push({ file, size: own, kind: file.endsWith(".score") ? "score" : "spans" });
			size += own;
		}
		return out;
	}

	read(file: string): string {
		return readFileSync(join(this.#dir, file), "utf8");
	}

	/** Langfuse won't ever take it. */
	giveUp(file: string): void {
		this.remove(file);
		this.#dropped += 1;
	}

	/** It is there: `body` as it was sent; one written anew meanwhile stays. */
	remove(file: string, body?: string): void {
		if (body !== undefined && this.#files.has(file) && this.read(file) !== body) return;
		rmSync(join(this.#dir, file), { force: true });
		this.#size -= this.#files.get(file) ?? 0;
		this.#files.delete(file);
	}

	#put(file: string, body: string): void {
		const fresh = join(this.#dir, `${randomUUID()}.new`);
		writeFileSync(fresh, body, { mode: 0o600 });
		renameSync(fresh, join(this.#dir, file));
		const size = Buffer.byteLength(body);
		this.#size += size - (this.#files.get(file) ?? 0);
		// At the end, also when it takes an older one's place.
		this.#files.delete(file);
		this.#files.set(file, size);
		for (const oldest of this.#files.keys()) {
			if (this.#size <= this.#limit || oldest === file) break;
			this.remove(oldest);
			this.#dropped += 1;
		}
	}
}
