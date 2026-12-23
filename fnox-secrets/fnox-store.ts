// The secrets of the profile `pi-roam`, through fnox. Reading a value asks fnox for that one. A change never lets fnox
// write the real config: fnox empties the file and fills it again, so being stopped then, or two at once, would cost
// every secret in it. fnox changes a private copy; the copy is checked; it takes the real file's place whole.

import { randomBytes } from "node:crypto";
import { chmod, mkdir, mkdtemp, open, readFile, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
	type Config,
	configPath,
	type Meant,
	readConfig,
	type SecretRow,
	secretsOf,
	wrongWith,
} from "./fnox-config.ts";
import { type FnoxCall, runFnox } from "./fnox-run.ts";
import { gone, trouble } from "./trouble.ts";

/** How often a change starts again when the config changed under it. */
const TRIES = 3;

/** What a save came to: `exists`, nothing was done, because the name has a value and replacing wasn't asked for. */
export type Saved = "saved" | "exists";

export type FnoxStoreOptions = {
	/** The plugin's own folder: private copies live in it for as long as a change takes. */
	readonly folder: string;
	readonly config?: string;
	/** How long fnox gets, in milliseconds (the tests' wish: 20 seconds otherwise). */
	readonly limit?: number;
	/** Called right before a copy takes the real file's place, for tests. */
	readonly beforeSwap?: () => Promise<void>;
};

export class FnoxStore {
	readonly #options: FnoxStoreOptions;
	/** The changes, one after another. */
	#queue: Promise<unknown> = Promise.resolve();

	constructor(options: FnoxStoreOptions) {
		this.#options = options;
	}

	/** fnox's global config, as a full path. */
	get config(): string {
		return this.#options.config ?? configPath();
	}

	/** Every secret's name and description. */
	async list(): Promise<SecretRow[]> {
		return secretsOf(await readConfig(this.config));
	}

	/** The value of `name`, decrypted by fnox. */
	async read(name: string, signal?: AbortSignal): Promise<string> {
		if (!(await this.list()).some((row) => row.name === name)) throw gone(name);
		const said = await this.#in(async (folder) =>
			this.#fnox({
				config: this.config,
				folder,
				args: ["--no-defaults", "--if-missing", "error", "get", name],
				signal,
			}),
		);
		return said.endsWith("\n") ? said.slice(0, -1) : said;
	}

	/** Saves `value` under `name`; over an existing one only with `replace`. */
	async save(
		{ name, value, description, replace }: { name: string; value: string; description: string; replace: boolean },
		signal?: AbortSignal,
	): Promise<Saved> {
		const meant: Meant = { kind: "save", name, value: value.trim(), description };
		const args = ["set", "-g", name, `--description=${description}`];
		return this.#change(meant, (exists) => (exists && !replace ? "exists" : { args, input: meant.value }), signal);
	}

	/** Changes what `name` is for, its value kept. */
	async describe(name: string, description: string, signal?: AbortSignal): Promise<void> {
		await this.#change(
			{ kind: "describe", name, description },
			(exists) => {
				if (!exists) throw gone(name);
				return { args: ["set", "-g", name, `--description=${description}`] };
			},
			signal,
		);
	}

	/** Deletes `name`. */
	async remove(name: string, signal?: AbortSignal): Promise<void> {
		await this.#change(
			{ kind: "remove", name },
			(exists) => {
				if (!exists) throw gone(name);
				return { args: ["remove", "-g", name] };
			},
			signal,
		);
	}

	/** Waits for the changes under way: the store is about to go. */
	async settled(): Promise<void> {
		await this.#queue;
	}

	#fnox(call: FnoxCall): Promise<string> {
		return runFnox({ ...call, ...(this.#options.limit === undefined ? {} : { limit: this.#options.limit }) });
	}

	/** One change, after those before it; `how` says by which command, or what it comes to without one. */
	#change(
		meant: Meant,
		how: (exists: boolean) => "exists" | Pick<FnoxCall, "args" | "input">,
		signal: AbortSignal | undefined,
	): Promise<Saved> {
		const next = this.#queue.then(async (): Promise<Saved> => {
			for (let tried = 0; tried < TRIES; tried++) {
				signal?.throwIfAborted();
				const before = await readConfig(this.config);
				const command = how(secretsOf(before).some(({ name }) => name === meant.name));
				if (command === "exists") return "exists";
				if (await this.#in((folder) => this.#throughCopy(before, meant, command, folder, signal))) return "saved";
			}
			throw trouble("busy");
		});
		this.#queue = next.catch(() => undefined);
		return next;
	}

	/** The change on a copy in `folder`, put in place; `false` when the real config is no longer the one copied. */
	async #throughCopy(
		before: Config,
		meant: Meant,
		command: Pick<FnoxCall, "args" | "input">,
		folder: string,
		signal: AbortSignal | undefined,
	): Promise<boolean> {
		const configFolder = join(folder, "config");
		const work = join(folder, "work");
		await mkdir(configFolder, { mode: 0o700 });
		await mkdir(work, { mode: 0o700 });
		const config = join(configFolder, "config.toml");
		await written(config, before.text, 0o600);
		await this.#fnox({ config, folder: work, configFolder, signal, ...command });
		const after = await readConfig(config);
		const wrong = wrongWith(before.data, after.data, meant);
		if (wrong !== undefined) throw trouble(wrong);
		// Beside the real file, so the rename stays on one disk; it takes the place of the link's target, not the link's.
		const partial = join(dirname(before.target), `.${basename(before.target)}.${randomBytes(6).toString("hex")}`);
		try {
			await written(partial, after.text, before.mode);
			await this.#options.beforeSwap?.();
			if (!(await still(before))) return false;
			await rename(partial, before.target);
			return true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).syscall !== undefined) throw trouble("not-saved");
			throw error;
		} finally {
			await rm(partial, { force: true });
		}
	}

	/** Runs `use` with a new private folder, gone afterwards. */
	async #in<T>(use: (folder: string) => Promise<T>): Promise<T> {
		await mkdir(this.#options.folder, { recursive: true, mode: 0o700 });
		const folder = await mkdtemp(join(this.#options.folder, "work-"));
		try {
			return await use(folder);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	}
}

/** Writes `text` to a new file `path` and has the disk keep it. */
async function written(path: string, text: string, mode: number): Promise<void> {
	const file = await open(path, "wx", mode);
	try {
		await file.writeFile(text);
		await file.sync();
	} finally {
		await file.close();
	}
	// `open` takes the process's mask off the permissions.
	await chmod(path, mode);
}

/** Whether the real config is still the one that was read. */
async function still(before: Config): Promise<boolean> {
	try {
		return (await realpath(before.path)) === before.target && (await readFile(before.target, "utf8")) === before.text;
	} catch {
		return false;
	}
}
