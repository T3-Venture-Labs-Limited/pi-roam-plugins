// The folder watchers of file automations, one per automation that is on and lives in a live place, on This device (the
// server's machine). `engine/watcher.ts` is ohmydsh's: a recursive watch and a scan every five minutes, a file fires
// once it has been quiet, what was there before never does. Here: which watchers run (the live rows decide), what each
// knows (kept in the store, so a restart fires what landed meanwhile and nothing twice), and the rights checked at each
// event. All of them stop with the object.

import {
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	reportWarning,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { checkRights } from "./access.ts";
import type { AutomationId } from "./contract.ts";
import { errorText } from "./engine/util.ts";
import { baselineKey, type FileMatch, FileWatcher } from "./engine/watcher.ts";
import { AutomationPlaces, type Placed } from "./places.ts";
import { automationsPlugin } from "./plugin.ts";
import { fileEvent, fullFolder } from "./sample.ts";
import { AutomationsStore, type StoredAutomation } from "./store.ts";

/** Why an event is tried again later: nothing is wrong with it. */
const LATER = new Set(["min-interval", "rate-limited", "global-rate-limited", "paused"]);

/** Runs the watchers on `host`; `catchUpMs` a test's shorter time between scans. */
export function serveWatchers(host: FacetHost<PiRoamPrincipal>, catchUpMs?: number): void {
	contribute(host, automationsPlugin.id("watchers"), (self) => {
		const store = self.get(AutomationsStore, {});
		const places = self.get(AutomationPlaces, {});
		const runtime = self.registry(ServerRuntime);
		const working = self.liveQuery(store.automations.working, { source: "file" }, { first: 500 });
		self.onLive(async (ctx) => {
			const running = new Map<AutomationId, { readonly key: string; stop(): void }>();
			const log = { info: () => {}, warn: (text: string) => reportWarning(text, ctx) };
			const sync = () => {
				const placed = new Map(places.list.value.map((place) => [place.automation, place]));
				const wanted = new Map<AutomationId, { readonly key: string; readonly row: StoredAutomation }>();
				for (const row of working.value.rows) {
					const place = placed.get(row.automation);
					// Every change of its settings or switch is another watcher; so is its move.
					if (place !== undefined) wanted.set(row.automation, { key: `${row.revision}:${place.workspace}`, row });
				}
				for (const [automation, watcher] of running) {
					if (wanted.get(automation)?.key === watcher.key) continue;
					watcher.stop();
					running.delete(automation);
				}
				for (const [automation, { key, row }] of wanted) {
					if (running.has(automation)) continue;
					running.set(automation, { key, stop: start(row, ctx) });
				}
			};
			/** Starts the watcher of `row`; answers its stop. */
			const start = (row: StoredAutomation, context: Context): (() => void) => {
				const { automation, settings } = row;
				if (settings.source.kind !== "file") return () => {};
				const { folder, pattern, settleSeconds, sibling } = settings.source;
				const source = {
					path: fullFolder(folder, runtime.value.home),
					pattern,
					settleMs: settleSeconds * 1000,
					...(sibling === undefined ? {} : { requireSibling: sibling }),
				};
				const known = new Set<string>();
				const held = new Set<string>();
				let baseline = row.baseline;
				let stopped = false;
				// What it knows is written in order, and before the events that follow.
				let writing: Promise<unknown> = Promise.resolve();
				const write = (paths: readonly string[], base?: string) => {
					writing = writing
						.then(() =>
							store.knowFiles(
								{ automation, paths: [...paths], ...(base === undefined ? {} : { baseline: base }) },
								context,
							),
						)
						.catch((error: unknown) => {
							if (context.abortSignal?.aborted !== true)
								log.warn(`automations: known files were not kept: ${errorText(error)}`);
						});
				};
				const watcher = new FileWatcher(automation, source, {
					isKnown: (real) => known.has(real),
					markKnown: (paths) => {
						for (const path of paths) known.add(path);
						write(paths);
					},
					hasBaseline: (key) => baseline === key,
					markBaseline: (key) => {
						baseline = key;
						write([], key);
					},
					onMatch: async (match) => {
						const done = await matched(row, match, held.has(match.real), context);
						if (done) held.delete(match.real);
						else held.add(match.real);
						return done;
					},
					log,
					...(catchUpMs === undefined ? {} : { catchUpMs }),
				});
				void (async () => {
					// A folder and pattern watched before go on from what is known; others start anew.
					if (baseline === baselineKey(source)) {
						for (let after: string | undefined; ; ) {
							const options = after === undefined ? {} : { after };
							const page = await store.files.of.page({ automation }, 1_000, context, options);
							for (const { path } of page.items) known.add(path);
							if (page.next === undefined) break;
							after = page.next;
						}
					}
					if (!stopped) await watcher.start();
				})().catch((error: unknown) => {
					if (context.abortSignal?.aborted !== true)
						log.warn(`automations: a folder is not watched: ${errorText(error)}`);
				});
				return () => {
					stopped = true;
					watcher.stop();
				};
			};
			/** Starts a run for `match`; `false`: held back for now, tried again by the next scan. */
			const matched = async (
				row: StoredAutomation,
				match: FileMatch,
				quiet: boolean,
				context: Context,
			): Promise<boolean> => {
				const place = places.list.value.find((each) => each.automation === row.automation);
				if (place === undefined) return false;
				return runtime.value.host.root((root) => fire(row, place, match, quiet, root), context);
			};
			const fire = async (
				row: StoredAutomation,
				{ workspace, name }: Pick<Placed, "name"> & { readonly workspace: WorkspaceId },
				match: FileMatch,
				quiet: boolean,
				root: Ctx<PiRoamPrincipal>,
			): Promise<boolean> => {
				// Its setter lost the machine or the place meanwhile: nothing more is said of what lands there.
				await checkRights(workspace, row.settings, row.actsAs, root);
				const event = fileEvent(match, Date.now());
				const run = await store.start({ automation: row.automation, name, event, test: false, quiet }, root);
				return run === null || !(run.status === "skipped" && LATER.has(run.reason));
			};
			const watches = [await working.watch(ctx), await places.list.watch(ctx)];
			try {
				for (const watch of watches) watch.start(async () => sync());
				sync();
				await untilAborted(ctx);
			} finally {
				for (const watcher of running.values()) watcher.stop();
				running.clear();
				for (const watch of watches) await watch.stop();
			}
		});
	});
}
