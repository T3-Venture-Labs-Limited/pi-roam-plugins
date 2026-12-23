// A folder's OpenSpec followed on its machine: read, then read again a moment after files of it changed (or on demand),
// one read at a time, each looking only at what changed. The follower hears of a read only when it found something
// different: a file saved in a worktree whose copy isn't the one shown moves nothing on any page.

import { BACKGROUND_CONTEXT, type Context, reportWarning } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { ProjectRead } from "./contract.ts";
import { forget, forgetUnwatched, nothingKnown, readProject, type WatchTarget } from "./reader.ts";

/** What is followed, and who is told. */
export type Following = {
	/** The machine as it is reached now: asked again after its watcher failed (a dropped connection). */
	readonly reach: (context: Context) => Promise<{ readonly env: ExecutionEnv; readonly home: string }>;
	readonly folder: string;
	/** Which paths may be read, asked anew at every read. */
	readonly allowed: (path: string) => boolean;
	readonly tell: (read: ProjectRead) => void;
};

/** A followed folder: read again now, all of it, and followed no more. */
export type Followed = { refresh(): Promise<void>; stop(): Promise<void> };

/** How long files stay quiet before they are read again, and the longest a steady stream of changes puts that off. */
const QUIET_MS = 250;
const LATEST_MS = 1_000;

/** When a read that failed is tried again, and when a watcher that failed is started anew. */
const RETRY_MS = 1_000;
const REWATCH_MS = 30_000;

/** Follows `at` until stopped or `context` ends; answers once it was read a first time. */
export async function followProject(at: Following, context: Context): Promise<Followed> {
	const known = nothingKnown();
	/** The paths changed since the last read began; `all`: anything may have. */
	let changed: Set<string> | "all" = "all";
	let on: { readonly env: ExecutionEnv; readonly home: string } | undefined;
	let told = "";
	/** The watchers running, by name: their targets as text, and how each stops. */
	const watchers = new Map<string, { readonly targets: string; readonly stop: () => Promise<void> }>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let retry: { readonly at: number; readonly timer: ReturnType<typeof setTimeout> } | undefined;
	/** Until when a watcher that failed isn't started again, by name. */
	const resting = new Map<string, number>();
	let warned = false;
	let waiting = 0;
	let stopped = false;
	/** The read under way, and the one asked for meanwhile, which serves everyone who asks before it begins. */
	let reading: Promise<void> | undefined;
	let next: Promise<void> | undefined;
	/** Whether the last read failed, and whether one before it found a project. */
	let failed = false;
	let found = false;

	const tell = (read: ProjectRead) => {
		const text = JSON.stringify(read);
		if (stopped || text === told) return;
		told = text;
		at.tell(read);
	};
	const read = async () => {
		if (stopped) return;
		on ??= await at.reach(context);
		const { env, home } = on;
		forget(known, changed === "all" ? undefined : changed);
		changed = new Set();
		waiting = 0;
		const { read, watch } = await readProject(env, at.folder, { home, allowed: at.allowed, known }, context);
		failed = false;
		found = read.kind === "ready";
		tell(read);
		for (const name of watchers.keys()) if ((watch[name] ?? []).length === 0) await unwatch(name);
		for (const [name, targets] of Object.entries(watch)) {
			const text = JSON.stringify(targets);
			if (stopped || targets.length === 0 || watchers.get(name)?.targets === text) continue;
			await unwatch(name);
			// One that couldn't start waits its time, whatever else is read meanwhile.
			const wait = (resting.get(name) ?? 0) - performance.now();
			if (wait > 0) {
				later(wait);
				continue;
			}
			if (!(await startWatching(env, name, targets, text))) {
				rest(name);
				continue;
			}
			// A change between the read and the watcher's start would go unseen.
			forgetUnwatched(known, targets);
			soon();
		}
	};
	const attempt = async () => {
		try {
			await read();
		} catch (error) {
			if (stopped || context.abortSignal?.aborted === true) return;
			// What was read before it failed can't be trusted, nor the machine it was read on.
			changed = "all";
			on = undefined;
			// One failure after a good read (a file replaced under it) is tried again first: the page keeps what it has.
			if (found && !failed) later(RETRY_MS);
			else tell({ kind: "problem", message: error instanceof Error ? error.message : String(error), fix: "" });
			failed = true;
		}
	};
	/** Reads once more: now, or once the read under way is over, one read for all who ask until then. */
	const again = (): Promise<void> => {
		if (reading === undefined) {
			reading = attempt().finally(() => {
				reading = undefined;
			});
			return reading;
		}
		next ??= reading.then(() => {
			next = undefined;
			return again();
		});
		return next;
	};
	/** Reads all of it again in a while: a watcher that couldn't start, or one that ended, is started anew by it. */
	const later = (after: number) => {
		const at = performance.now() + after;
		// The sooner of two: the read it makes asks for the later one again.
		if (stopped || (retry !== undefined && retry.at <= at)) return;
		clearTimeout(retry?.timer);
		const timer = setTimeout(() => {
			retry = undefined;
			changed = "all";
			void again();
		}, after);
		retry = { at, timer };
	};
	/** Leaves watcher `name` alone for a while: it couldn't start, or it ended by itself. */
	const rest = (name: string) => {
		resting.set(name, performance.now() + REWATCH_MS);
		later(REWATCH_MS);
	};
	const soon = () => {
		if (stopped) return;
		clearTimeout(timer);
		const now = performance.now();
		waiting ||= now;
		timer = setTimeout(() => void again(), Math.max(0, Math.min(QUIET_MS, waiting + LATEST_MS - now)));
	};
	const unwatch = async (name: string) => {
		const watcher = watchers.get(name);
		watchers.delete(name);
		await watcher?.stop();
	};
	/** Starts watcher `name` on `targets`; whether it could. */
	const startWatching = async (
		env: ExecutionEnv,
		name: string,
		targets: readonly WatchTarget[],
		text: string,
	): Promise<boolean> => {
		let over = false;
		const started = await env.watch(
			targets,
			(change) => {
				if (change.kind === "paths" && changed !== "all") for (const path of change.paths) changed.add(path);
				else changed = "all";
				if (change.kind !== "failed") return soon();
				// This watcher is over: the next read starts another, on the machine as it is reached then.
				over = true;
				on = undefined;
				watchers.delete(name);
				rest(name);
			},
			context,
		);
		if (started.ok) {
			const stop = () => started.value.stop(BACKGROUND_CONTEXT);
			if (stopped || over) await stop();
			else watchers.set(name, { targets: text, stop });
			return true;
		}
		if (!stopped && context.abortSignal?.aborted !== true && !warned)
			reportWarning(`openspec: ${at.folder} is not watched: ${started.error.message}`, context);
		warned = true;
		return false;
	};
	await again();
	return {
		refresh: () => {
			changed = "all";
			return again();
		},
		stop: async () => {
			stopped = true;
			clearTimeout(timer);
			clearTimeout(retry?.timer);
			await Promise.all([...watchers.keys()].map(unwatch));
		},
	};
}
