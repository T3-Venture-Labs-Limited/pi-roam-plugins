// How runs ended, on the server: what sessions report (`report.ts`), and asking the session of a run nobody reported.
// Asking opens a session's worker, never its agent. A run still in its session's queue waits there, maybe for days, and is
// asked for once an hour: its session reports it when it goes on.

import type { Static } from "@earendil-works/pi-roam/v1";
import {
	allow,
	type Ctx,
	constant,
	contribute,
	deny,
	type EpochMs,
	type FacetHost,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	reportWarning,
	type SessionId,
	sleep,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { placeNow } from "./access.ts";
import { type AutomationId, KEPT_DAYS, type RunPlace, type SaidRun } from "./contract.ts";
import { errorText } from "./engine/util.ts";
import { RunRecords, RunReports } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { AutomationsStore } from "./store.ts";

/** How long after a run started its session is asked, and how often it is looked for (a test's own, in ms). */
const askMs = (): number => Number(process.env.AUTOMATIONS_ASK_MS || 600_000);
/** In how many looks a run that waits, or whose delivery failed, is asked for once. */
const WAITING_EVERY = 6;
/** How many sessions are asked at once. */
const AT_ONCE = 4;
/** How long a session has to answer: its worker may have to start. */
const ANSWER_MS = 60_000;
/** How long a press on a run waits for its place. */
const PRESS_MS = 5_000;

const DAY_MS = 86_400_000;

type Store = Reference<typeof AutomationsStore>;

/** Serves the reports and the asking on `host`. */
export function serveResults(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RunReports,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(AutomationsStore, {});
			return {
				ended: async ({ automation, run, said }, ctx) => {
					await store.said({ automation, run, session, said }, ctx);
					return null;
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("automations: a session's own worker reports"),
				),
		},
	);
	contribute(host, automationsPlugin.id("results"), (self) => {
		const store = self.get(AutomationsStore, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			let tidied = 0;
			for (let first = true; ; ) {
				try {
					const now = Date.now();
					if (first) await store.mendLog(ctx);
					if (now - tidied >= DAY_MS) {
						await store.tidyLog({ before: (now - KEPT_DAYS * DAY_MS) as EpochMs }, ctx);
						tidied = now;
					}
					// A report may have been lost while the server was away: the first look asks for all.
					const asked = first ? now : now - askMs() * WAITING_EVERY;
					const open = await store.openRuns(
						{ before: (now - askMs()) as EpochMs, asked: asked as EpochMs, failed: (now - DAY_MS) as EpochMs },
						ctx,
					);
					first = false;
					const ask = async () => {
						for (let run = open.shift(); run !== undefined; run = open.shift())
							await runtime.value.host.root((root) => settle(store, run!, root), ctx);
					};
					await Promise.all(Array.from({ length: AT_ONCE }, ask));
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					// Tried again at the next look: the runs themselves go on without it.
					reportError("automations: how runs ended could not be looked at", error, ctx);
				}
				await sleep(askMs(), ctx);
			}
		});
	});
}

type OpenRun = {
	readonly automation: AutomationId;
	readonly run: string;
	readonly session: SessionId;
	/** Its delivery failed on its time. */
	readonly failed?: boolean;
};

/** Asks a run's session how it stands and keeps what it says. */
async function settle(
	store: Store,
	{ automation, run, session, failed = false }: OpenRun,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	try {
		// An archived or removed session tells nothing any more; restored, its worker may still report.
		const said =
			(await placeNow(session, root)) === undefined
				? null
				: await ask({ automation, run, session }, ANSWER_MS, root);
		// A delivery that failed for good left no message: it stays failed.
		if (said !== null || !failed) await store.said({ automation, run, session, said: said ?? LOST }, root);
		await store.asked({ automation, run }, root);
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		// Its machine is off, or it was slow: asked again at the next look.
		reportWarning(`automations: a session didn't say how its run stands: ${errorText(error)}`, root);
	}
}

const LOST: SaidRun = {
	outcome: "lost",
	reason: "",
	error: "",
	line: "",
	endedAt: 0 as EpochMs,
	conversation: "",
	entry: 0,
};

/** What the session's own record of a run says (`null`: it has none). */
async function ask(
	{ automation, run, session }: OpenRun,
	ms: number,
	root: Ctx<PiRoamPrincipal>,
): Promise<SaidRun | null> {
	const records = await root.get(RunRecords, { session });
	try {
		return await records.read({ automation, run }, withAbortSignal(AbortSignal.timeout(ms), root));
	} finally {
		records.release();
	}
}

/** Where a run's message is, asked of its session where the log doesn't know; `null`: it can't be said now. */
export async function placeOf(
	{
		store,
		automation,
		run,
		server,
	}: { store: Store; automation: AutomationId; run: string; server: Pick<Host<PiRoamPrincipal>, "root"> },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Static<typeof RunPlace> | null> {
	const read = async () => {
		const row = await store.logged({ automation, run }, ctx);
		if (row === null || row.session === "") return undefined;
		return row;
	};
	const row = await read();
	if (row === undefined) return null;
	const placed = ({ session, conversation, entry }: Pick<typeof row, "session" | "conversation" | "entry">) =>
		entry > 0 ? { session, conversation, entry } : null;
	if (row.entry > 0) return placed(row);
	const { session } = row;
	try {
		return await server.root(async (root) => {
			const said = await Promise.race([
				ask({ automation, run, session }, PRESS_MS, root),
				sleep(PRESS_MS, root).then(() => null),
			]);
			if (said === null) return null;
			await store.said({ automation, run, session, said }, root);
			return placed({ session, ...said });
		}, ctx);
	} catch {
		// Slow, archived or away: the session opens as usual, or says itself why not.
		return null;
	}
}
