// When things happen: the checks at their times and at his press, the batches for the agent, the tasks that go to
// Todoist by themselves, and putting old drafting chats away. One object for the Pi's life; a minute's look at the
// clock, since a laptop's sleep stops a timer but not the time.

import {
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { checkAll } from "./checks.ts";
import { draft, tidy, unstick } from "./drafting.ts";
import { lookMs, now, timeZone } from "./env.ts";
import { LessonsStore } from "./lessons/store.ts";
import { learn, tidyLooks } from "./lessons/work.ts";
import { needsPlugin } from "./plugin.ts";
import { saveLeft, saveTask } from "./saving.ts";
import { TalksStore } from "./talks-store.ts";
import { checkDue } from "./when.ts";

const KEEP_MS = 14 * 24 * 60 * 60 * 1_000;
/** How soon a check is tried again when a place failed that may work soon. */
const AGAIN_MS = 5 * 60_000;
/** How often a check is tried again for a place that fails. */
const TRIES = 3;

/** What the owner's object asks for. */
export const Desk = needsPlugin.local("desk", {
	version: 1,
	params: {},
	members: {
		/** Looks for messages, then has what is new drafted; a check under way is joined. Answers once it looked. */
		check: method(obj({})),
		/** Checks when a time is due; after a check where a place failed, again a few minutes later. */
		due: method(obj({}), bool()),
		/** Has what waits for a verdict drafted. */
		draft: method(obj({})),
	},
});

/** Serves `Desk` and runs the clock on `host`. */
export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Desk, (_params, self) => {
		const store = self.get(TalksStore, {});
		const lessons = self.get(LessonsStore, {});
		const runtime = self.registry(ServerRuntime);
		let checking: Promise<void> | undefined;
		let drafting: Promise<void> | undefined;
		/** When a check is tried again because a place failed that may work soon (0: not), and how often it was. */
		let againAt = 0;
		let tries = 0;
		const asServer = (fn: (root: Ctx<PiRoamPrincipal>) => Promise<void>) =>
			// To its end, also when the page that asked goes.
			runtime.value.host.root(fn, BACKGROUND_CONTEXT);
		const drafted = () => {
			// With a check under way more may come: one agent for all of it, not one for each place.
			drafting ??= asServer(async (root) => {
				await checking?.catch(() => {});
				await draft(store, lessons, root);
			}).finally(() => {
				drafting = undefined;
			});
			return drafting;
		};
		const checked = () => {
			checking ??= asServer(async (root) => {
				await store.check({ under: true }, root);
				try {
					const { looked, again } = await checkAll(store, lessons, root);
					if (looked && !again) tries = 0;
					else tries++;
					// A place that keeps failing has the next time of the day; it is named on the page meanwhile.
					againAt = tries === 0 || (looked && tries > TRIES) ? 0 : now() + AGAIN_MS;
					if (againAt === 0) tries = 0;
				} finally {
					if (store.checking.value) await store.check({ under: false }, root);
				}
			}).finally(() => {
				checking = undefined;
			});
			return checking;
		};
		return {
			check: async () => {
				await checked();
				void drafted().catch((error: unknown) => reportError("needs-you: drafting", error, BACKGROUND_CONTEXT));
				return null;
			},
			due: async () => {
				const at = now();
				if (at < againAt) return false;
				if (againAt === 0 && !checkDue(store.settings.value.times, store.last.value, at, timeZone())) return false;
				await checked();
				return true;
			},
			draft: async () => {
				await drafted();
				return null;
			},
		};
	});
	contribute(host, needsPlugin.id("desk-clock"), (self) => {
		const store = self.get(TalksStore, {});
		const lessons = self.get(LessonsStore, {});
		const desk = self.get(Desk, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) =>
			runtime.value.host.root(async (root) => {
				const tried = async (what: string, fn: () => Promise<unknown>) => {
					try {
						await fn();
					} catch (error) {
						if (root.abortSignal?.aborted === true) throw error;
						reportError(`needs-you: ${what}`, error, root);
					}
				};
				await tried("a check a stop cut off", () => store.check({ under: false }, root));
				if (store.round.value.workingAt === 0)
					await tried("a batch a stop cut off", () => store.giveBack({}, root));
				await tried("a look a stop cut off", () => lessons.giveBack({}, root));
				await tried("what a stop left being saved", () => saveLeft(store, lessons, root));
				for (;;) {
					const at = now();
					const { autoTasks } = store.settings.value;
					await tried("the clock", () => store.tick({ now: at as EpochMs, old: (at - KEEP_MS) as EpochMs }, root));
					await tried("a batch without an end", () => unstick(store, root));
					await tried("a check", () => desk.due({}, root));
					await tried("drafting", () => desk.draft({}, root));
					if (autoTasks)
						await tried("adding tasks", async () => {
							for (const named of await store.tasks({}, root)) await saveTask(store, named, root);
						});
					await tried("putting drafting chats away", () => tidy(store, root));
					await tried("the lessons' clock", () => lessons.tick({ now: at as EpochMs }, root));
					await tried("learning", () => learn(lessons, store.settings.value.model, root));
					await tried("putting learning chats away", () => tidyLooks(lessons, root));
					await sleep(lookMs(), root);
				}
			}, ctx),
		);
	});
}
