// The plugin on a chat's worker: its runs are followed and handed over while its harness is open.

import { contribute, defineFacet, until, withCancel } from "@earendil-works/pi-roam/v1";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Follower } from "./follow.ts";
import { RunFeed } from "./own.ts";
import { langfusePlugin } from "./plugin.ts";
import { serveTools } from "./weekly/tools.ts";

export default defineFacet((host) => {
	serveTools(host);
	contribute(host, langfusePlugin.id("follow"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const busy = self.writable<number>(0);
		// A chat being handed over isn't put to sleep.
		self.contribute(WorkerBusy, busy);
		self.onLive(async (live) => {
			const { session, host: worker } = runtime.value;
			const feed = worker.hold(RunFeed, { session }, live);
			try {
				while (live.abortSignal?.aborted !== true) {
					const open = (await until(harness, (now) => now !== undefined, live))!;
					// Another harness, or none: this one's conversations can't be read any more.
					const { context, cancel } = withCancel(live);
					const watch = await harness.watch(context);
					try {
						watch.start(async (call) => {
							if (call.kind === "value" && call.value !== open) cancel();
						});
						if (harness.value === open)
							await new Follower(session, open.durable, feed).run((now) => busy.set(now ? 1 : 0), context);
					} finally {
						cancel();
						await watch.stop();
					}
				}
			} finally {
				feed.release();
			}
		});
	});
});
