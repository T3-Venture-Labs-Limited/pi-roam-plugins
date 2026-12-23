// The journal's clock: a look at the time and the notes each half minute, since a laptop's sleep stops a timer but not the
// time, the reminders, and the guide's rounds. One object for the Pi's life.

import { contribute, type FacetHost, type PiRoamPrincipal, reportError, sleep } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { lookMs } from "./env.ts";
import { Guide } from "./guide.ts";
import { Keeper } from "./keeper.ts";
import { journalPlugin } from "./plugin.ts";
import { notify } from "./remind.ts";

/** What a notification says. The page's texts are translated; the desktop's language is his own. */
const REMINDERS = {
	morning: ["Your morning journal", "A story, a question and one promise. Open Journal in Pi Roam."],
	evening: ["Your evening journal", "How did today's promise go? Open Journal in Pi Roam."],
} as const;

/** Runs the clock on `host`. */
export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, journalPlugin.id("clock"), (self) => {
		const keeper = self.get(Keeper, {});
		const guide = self.get(Guide, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) =>
			runtime.value.host.root(async (root) => {
				const tried = async (what: string, fn: () => Promise<unknown>) => {
					try {
						await fn();
					} catch (error) {
						if (root.abortSignal?.aborted === true) throw error;
						reportError(`journal: ${what}`, error, root);
					}
				};
				for (;;) {
					await tried("the clock", async () => {
						const { remind } = await keeper.look({}, root);
						if (remind === "") return;
						const [title, body] = REMINDERS[remind];
						await notify(title, body);
					});
					await tried("the guide's chats", () => guide.tidy({}, root));
					await tried("the guide", () => guide.round({}, root));
					await sleep(lookMs(), root);
				}
			}, ctx),
		);
	});
}
