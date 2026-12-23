// How a run ended, told by the session it ran in (its worker). Durable's hooks say when the agent's work ended and
// which stretch of the conversation it was; the runs' messages in it (`RunEntry`) carry their names. An answer is told
// from `afterRun`, which comes before a session can archive itself; the other ends from `onRunEnd`, which comes once
// and never again after a crash. What is lost then the server asks for (`results.ts`), which reads the session's own
// record of the message (`serveRecords`).

import {
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	type EpochMs,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
	sleep,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, drawnInput } from "@earendil-works/pi-roam/v1/harness";
import {
	defineExtension,
	type EntryId,
	type EntryRecord,
	GenerationTask,
	hook,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type AutomationId, RunEntry, type RunNote, type SaidRun } from "./contract.ts";
import { firstLine } from "./line.ts";
import { keptId, RunRecords, RunReports } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";

/** How long a session that is about to end waits for its report. */
const HOLD_MS = 5_000;
/** How often telling the server is tried, while it reloads. */
const TRIES = 3;
/** How many entries are read at once. */
const AT_ONCE = 200;

/** Reports runs from a session's worker, and answers the server about them. */
export function serveReports(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, automationsPlugin.id("reports"), (part) => {
		const server = part.get(RunReports, { session: part.registry(WorkerRuntime).value.session });
		const tell = async (runs: readonly RunMessage[], said: Omit<SaidRun, "entry">, context: Context) => {
			for (const { automation, run, entry } of runs)
				for (let tried = 1; ; tried++) {
					try {
						await server.ended({ automation, run, said: { ...said, entry } }, context);
						break;
					} catch (error) {
						if (context.abortSignal?.aborted === true) return;
						// Lost for good: the server asks when it hears nothing.
						if (tried === TRIES) {
							reportError("automations: how a run ended wasn't told", error, context);
							break;
						}
						await sleep(500, context).catch(() => {});
					}
				}
		};
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: automationsPlugin.id("reports"),
				hooks: [
					hook(GenerationTask, {
						afterRun: async (end, api, context) => {
							const report = async () => {
								const runs = await runsIn(api, end, context);
								if (runs.length === 0) return;
								const line = firstLine(textOf(await api.entry(end.answer, context)));
								const said = { ...ANSWERED, line, endedAt: Date.now() as EpochMs };
								await tell(
									runs,
									{ ...said, conversation: conversationKey(api.conversationId) },
									BACKGROUND_CONTEXT,
								);
							};
							// Reading it back is within the limit too: a long run's chat never waits for this.
							await Promise.race([
								report().catch((error) => reportError("automations: a run's end wasn't read", error, context)),
								sleep(HOLD_MS, context).catch(() => {}),
							]);
							return undefined;
						},
						onRunEnd: async (end, api, context) => {
							if (end.kind === "answered" || end.first === undefined || end.last === undefined) return;
							const runs = await runsIn(api, { first: end.first, last: end.last }, context);
							const said = { ...brokenOff(end.reason, end.detail), endedAt: Date.now() as EpochMs };
							const conversation = conversationKey(api.conversationId);
							await tell(runs, { ...said, conversation }, BACKGROUND_CONTEXT);
						},
					}),
				],
			}),
		]);
	});
	serveRecords(host);
}

const ANSWERED = { outcome: "done", reason: "", error: "" } as const;

/** How work that broke off for `reason` is said: someone's Stop (or a reset) stopped it, anything else failed. */
function brokenOff(reason: string, detail: unknown): Pick<SaidRun, "outcome" | "reason" | "error" | "line"> {
	const stopped = reason === "aborted" || reason === "reset";
	const error = stopped || typeof detail !== "string" ? "" : detail.slice(0, 500);
	return { outcome: stopped ? "stopped" : "failed", reason: reason.slice(0, 100), error, line: "" };
}

/** A run's message in a conversation. */
type RunMessage = { readonly automation: AutomationId; readonly run: string; readonly entry: EntryId };

/** What the hooks read of their conversation. */
type Reads = {
	entries(
		query: { minEntryId: EntryId; maxEntryId: EntryId; order: "ascending" },
		limit: number,
		cursor: never,
		context: Context,
	): Promise<{ readonly items: readonly EntryRecord[]; readonly next?: unknown }>;
};

/** The runs whose messages are in the stretch from `first` to `last`. */
async function runsIn(
	api: Reads,
	{ first, last }: { readonly first: EntryId; readonly last: EntryId },
	context: Context,
): Promise<RunMessage[]> {
	const runs: RunMessage[] = [];
	const query = { minEntryId: first, maxEntryId: last, order: "ascending" } as const;
	for (let cursor: unknown; ; ) {
		const { items, next } = await api.entries(query, AT_ONCE, cursor as never, context);
		for (const entry of items) {
			if (entry.kind !== RunEntry.kind) continue;
			// Written by this plugin's server alone, as `RunNote`.
			const note = drawnInput(entry)?.data as RunNote | undefined;
			if (note !== undefined) runs.push({ automation: note.automation, run: note.run, entry: entry.id });
		}
		if (next === undefined) return runs;
		cursor = next;
	}
}

/** The words of an answer. */
function textOf(entry: EntryRecord | undefined): string {
	const message = entry?.model?.[0];
	if (message?.role !== "assistant") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
}

/** Serves what the session's own record of a run's message says, to the server alone. */
function serveRecords(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RunRecords,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				read: async ({ automation, run }, ctx: Ctx<PiRoamPrincipal>) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (known === null || known === undefined || !known.known || known.ended)
						throw invalid("args", "automations: this session's work ended");
					const id = keptId(automation, run);
					return open.durable.commit(async (tx) => {
						// The main one first: the message went to the one that was main then.
						const conversations = [conversationId(known.main)];
						for (let cursor: Parameters<typeof tx.scanConversations>[2]; ; ) {
							const page = await tx.scanConversations({}, AT_ONCE, cursor);
							conversations.push(...page.items.map((each) => each.id));
							if (page.next === undefined) break;
							cursor = page.next;
						}
						for (const conversation of conversations) {
							const record = await tx.submissionByRequest(conversation, id);
							if (record === undefined || record.type !== "input") continue;
							const place = { conversation: conversationKey(conversation), entry: record.entry ?? 0 };
							const none = { reason: "", error: "", line: "", endedAt: 0 as EpochMs };
							if (record.status === "queued") return { outcome: "waiting", ...none, ...place } as const;
							if (record.status === "placed") return { outcome: "running", ...none, ...place } as const;
							if (record.status === "unanswered")
								// The record has no moment: the log takes the run's own (`said` in `log-store.ts`).
								return { ...brokenOff(record.reason, record.detail), endedAt: 0 as EpochMs, ...place };
							const answer = await tx.entry(record.answer);
							const said = answer?.model?.[0];
							const endedAt = (said?.role === "assistant" ? said.timestamp : Date.now()) as EpochMs;
							return { ...ANSWERED, line: firstLine(textOf(answer)), endedAt, ...place };
						}
						return null;
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("automations: the server asks this")),
		},
	);
}
