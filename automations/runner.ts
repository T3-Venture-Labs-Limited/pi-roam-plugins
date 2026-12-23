// What starts and delivers runs on the server, one object for the Pi's life: the timer of the next due time, and the
// deliveries of runs on their way. All of it ends with the object: an apply or a stop leaves no timer, and a run cut off
// is still `pending`, so the next object takes it up.
//
// One timer waits for the earliest time of every schedule that is on and lives in a live place; nothing is asked of the
// store meanwhile. It looks at the clock at least once a minute, since a laptop's sleep stops a timer but not the clock,
// and at the computer's time zone with it: once that changed, the store moves what follows it (`lookAtClock`).

import {
	type Context,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	sleep,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { computerZone, lookMs } from "./clock.ts";
import type { AutomationId } from "./contract.ts";
import { deliver, LiveSessions } from "./deliver.ts";
import { desktopNotify } from "./engine/util.ts";
import { AutomationPlaces } from "./places.ts";
import { automationsPlugin } from "./plugin.ts";
import { AutomationsStore } from "./store.ts";

/** How many runs are delivered at once, each of another automation. */
const AT_ONCE = 4;

/** Runs the timer and the deliveries on `host`. */
export function serveRunner(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [LiveSessions]);
	contribute(host, automationsPlugin.id("timer"), (self) => {
		const store = self.get(AutomationsStore, {});
		const places = self.get(AutomationPlaces, {});
		// The earliest first; past a thousand schedules the later ones come up as the earlier ones move on.
		const schedules = self.liveQuery(store.automations.working, { source: "schedule" }, { first: 1_000 });
		self.onLive(async (ctx) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			let starting = false;
			/** The first schedule due: one in an archived place waits for its restore. */
			const first = () => {
				const named = new Map(places.list.value.map((place) => [place.automation, place.name]));
				for (const { automation, nextAt } of schedules.value.rows) {
					const name = named.get(automation);
					if (nextAt > 0 && name !== undefined) return { automation, nextAt, name };
				}
				return undefined;
			};
			const arm = () => {
				clearTimeout(timer);
				timer = undefined;
				if (starting || ctx.abortSignal?.aborted === true) return;
				const next = first();
				const wait = next === undefined ? lookMs() : Math.min(Math.max(next.nextAt - Date.now(), 0), lookMs());
				timer = setTimeout(look, wait);
			};
			const look = async () => {
				starting = true;
				try {
					const known = store.timeZone.value;
					// The live rows show what it moved a turn later; a row still seen as due then starts nothing (`startDue`).
					if (computerZone(known) !== known) await store.lookAtClock(ctx);
					for (let due = first(); due !== undefined && due.nextAt <= Date.now(); due = first()) {
						// Its commit moves its next time on, and the live rows with it: the loop never sees the same time twice.
						await store.startDue({ automation: due.automation, name: due.name }, ctx);
						if (ctx.abortSignal?.aborted === true) return;
						await untilMoved(due);
					}
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					reportError("automations: a scheduled run could not start", error, ctx);
					// Tried again at the next look, never at once.
					await sleep(1_000, ctx).catch(() => {});
				} finally {
					starting = false;
					arm();
				}
			};
			/** Waits until the live rows show that `due` moved on (the commit's own batch, a turn later at most). */
			const untilMoved = async ({ automation, nextAt }: { automation: AutomationId; nextAt: number }) => {
				for (let turn = 0; turn < 50; turn++) {
					const now = first();
					if (now?.automation !== automation || now.nextAt !== nextAt) return;
					await sleep(10, ctx);
				}
				throw new Error(`automations: the time of ${automation} did not move on`);
			};
			// The zone may have changed while Pi was off: looked at before anything is due.
			await store.lookAtClock(ctx);
			const watches = [await schedules.watch(ctx), await places.list.watch(ctx)];
			try {
				for (const watch of watches) watch.start(async () => arm());
				arm();
				await untilAborted(ctx);
			} finally {
				clearTimeout(timer);
				for (const watch of watches) await watch.stop();
			}
		});
	});
	contribute(host, automationsPlugin.id("deliveries"), (self) => {
		const store = self.get(AutomationsStore, {});
		const places = self.get(AutomationPlaces, {});
		const runtime = self.registry(ServerRuntime);
		const pending = self.liveQuery(store.pending.all, {}, { first: 200 });
		self.onLive(async (ctx) => {
			/** The automations with a delivery under way: one at a time each, so one session is made, in order. */
			const busy = new Set<AutomationId>();
			const notify = desktopNotify();
			const take = () => {
				for (const run of pending.value.rows) {
					if (busy.size >= AT_ONCE || ctx.abortSignal?.aborted === true) return;
					if (busy.has(run.automation)) continue;
					busy.add(run.automation);
					void go(run, ctx).finally(() => {
						busy.delete(run.automation);
						take();
					});
				}
			};
			const go = async (run: (typeof pending.value.rows)[number], context: Context) => {
				try {
					await runtime.value.host.root(
						(root) =>
							deliver(
								{
									store,
									root,
									run,
									workspace: places.list.value.find((place) => place.automation === run.automation)?.workspace,
								},
								notify,
							),
						context,
					);
					// The row leaves the live list in the settle's own commit; a turn lets this reader see it.
					await sleep(0, context);
				} catch (error) {
					if (context.abortSignal?.aborted === true) return;
					reportError("automations: a run could not be settled", error, context);
					await sleep(5_000, context).catch(() => {});
				}
			};
			const watch = await pending.watch(ctx);
			try {
				watch.start(async () => take());
				take();
				await untilAborted(ctx);
			} finally {
				await watch.stop();
			}
		});
	});
}
