// A locked chat in its worker: the lock and its few tools (`locked.ts`), and telling the server how its turn ended.
// Every chat's worker runs this; in any other chat it only finds that the chat isn't a locked one. The end is told by a
// hook Durable calls once, never again after a crash; what is lost then the server asks for (`chats.ts`).

import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	invalid,
	reportError,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, GenerationTask, hook, LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ContentChat } from "./content/own.ts";
import { type Entries, GATE, type Lock, lockedFor, serveLockedTools } from "./locked.ts";
import { DraftingChat, DraftingNow } from "./own.ts";
import { needsPlugin } from "./plugin.ts";

/** How often telling the server is tried, while it reloads. */
const TRIES = 3;
/** How far back an answer is looked for. */
const BACK = 100;

export default defineFacet((host, self) => {
	// A registry is read from an object's `self`: this object reads the worker's session for the tool.
	let session: SessionId | undefined;
	contribute(host, needsPlugin.id("report"), (part) => {
		session = part.registry(WorkerRuntime).value.session;
		const drafting = part.get(DraftingChat, { session });
		const content = part.get(ContentChat, { session });
		const tell = async (lock: Lock, problem: string) => {
			for (let tried = 1; ; tried++) {
				try {
					await (lock === "drafts" || lock === "lessons" ? drafting : content).ended(
						{ problem },
						BACKGROUND_CONTEXT,
					);
					return;
				} catch (error) {
					// Lost for good: the server asks when it hears nothing.
					if (tried === TRIES)
						return reportError("needs-you: a locked chat's end wasn't told", error, BACKGROUND_CONTEXT);
				}
			}
		};
		part.contribute(HarnessPlugins, [
			GATE,
			defineExtension({
				name: needsPlugin.id("report"),
				hooks: [
					hook(GenerationTask, {
						onRunEnd: async (run, api, context) => {
							const lock = await lockedFor(api as unknown as Entries, context);
							if (lock !== undefined) await tell(lock, run.kind === "answered" ? "" : problemOf(run));
						},
					}),
				],
			}),
		]);
	});
	host.serve(
		DraftingNow,
		(_params, _principal, _admitted, own) => {
			const harness = own.registry(SessionHarness);
			const settings = own.registry(SessionSettings);
			return {
				read: async (_args, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (known === null || known === undefined || !known.known || known.ended)
						throw invalid("args", "needs-you: this chat's work ended");
					const found = await open.durable.conversation(conversationId(known.main), ctx);
					if (found === undefined) return { working: true, problem: "" };
					return found.commit(async (tx) => {
						const { run, runFailure } = await tx.doc(LiveDoc, found.id);
						const { items } = await tx.scanEntries({ conversationId: found.id, order: "descending" }, BACK);
						// Without an answer or a failure its turn has yet to begin.
						const began = runFailure !== undefined || items.some(({ model }) => model?.[0]?.role === "assistant");
						return {
							working: run !== undefined || !began,
							problem: runFailure === undefined ? "" : problemOf(runFailure),
						};
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("needs-you: the server only")),
		},
	);
	serveLockedTools(self, () => session);
});

/** Why a turn gave no answer. */
function problemOf({ reason, detail }: { readonly reason: string; readonly detail?: string }): string {
	if (reason === "aborted" || reason === "reset") return "You stopped the chat that worked on it.";
	return (detail || reason).slice(0, 300);
}
