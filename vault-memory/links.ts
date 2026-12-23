// Where folders lead. A link into a drive that hangs would hold up everything here, so the index's process looks, and
// what it said is kept: a message waits for it a moment at most, and goes on with what is known.

/** How long a message waits, and how long an answer is good. */
const WAIT_MS = 700;
const GOOD_MS = 5 * 60_000;

export class Links {
	readonly #look: (paths: readonly string[], ms: number) => Promise<readonly string[]>;
	readonly #known = new Map<string, { readonly to: string; readonly at: number }>();
	#looking = new Set<string>();

	constructor(look: (paths: readonly string[], ms: number) => Promise<readonly string[]>) {
		this.#look = look;
	}

	/** Where `paths` lead; the path itself while that isn't known. */
	readonly of = async (paths: readonly string[]): Promise<readonly string[]> => {
		const now = Date.now();
		const fresh = paths.filter((path) => !this.#known.has(path) && !this.#looking.has(path));
		const stale = paths.filter(
			(path) => (this.#known.get(path)?.at ?? now) < now - GOOD_MS && !this.#looking.has(path),
		);
		if (stale.length > 0) void this.#ask(stale);
		if (fresh.length > 0) {
			let timer: ReturnType<typeof setTimeout> | undefined;
			await Promise.race([
				this.#ask(fresh),
				new Promise((done) => {
					timer = setTimeout(done, WAIT_MS);
				}),
			]);
			clearTimeout(timer);
		}
		return paths.map((path) => this.#known.get(path)?.to ?? path);
	};

	/** Asks for each on its own: one that hangs doesn't keep the others. */
	async #ask(paths: readonly string[]): Promise<void> {
		await Promise.all(
			[...new Set(paths)].map(async (path) => {
				this.#looking.add(path);
				try {
					const [to] = await this.#look([path], 60_000);
					this.#known.set(path, { to: to ?? path, at: Date.now() });
				} catch {
					// Asked again with the next message.
				} finally {
					this.#looking.delete(path);
				}
			}),
		);
	}
}
