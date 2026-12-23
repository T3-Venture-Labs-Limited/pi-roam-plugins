// A guide chat in its worker: the lock and its tools (`locked.ts`), and telling the server how its turn ended.
// Every chat's worker runs this; in any other chat it only finds that the chat isn't a locked one. The end is told by a
// hook Durable calls once, never again after a crash; what is lost then the server asks for (`guide.ts`).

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
import { type Entries, GATE, isLocked, serveGuideTools } from "./locked.ts";
import { GuideChat, GuideNow } from "./own.ts";
import { journalPlugin } from "./plugin.ts";

/** How often telling the server is tried, while it reloads. */
const TRIES = 3;
/** How far back an answer is looked for. */
const BACK = 100;

export default defineFacet((host, self) => {
	// A registry is read from an object's `self`: this object reads the worker's session for the tool.
	let session: SessionId | undefined;
	contribute(host, journalPlugin.id("report"), (part) => {
		session = part.registry(WorkerRuntime).value.session;
		const server = part.get(GuideChat, { session });
		const tell = async (problem: string) => {
			for (let tried = 1; ; tried++) {
				try {
					await server.ended({ problem }, BACKGROUND_CONTEXT);
					return;
				} catch (error) {
					// Lost for good: the server asks when it hears nothing.
					if (tried === TRIES)
						return reportError("journal: a guide chat's end wasn't told", error, BACKGROUND_CONTEXT);
				}
			}
		};
		part.contribute(HarnessPlugins, [
			GATE,
			defineExtension({
				name: journalPlugin.id("report"),
				hooks: [
					hook(GenerationTask, {
						onRunEnd: async (run, api, context) => {
							if (!(await isLocked(api as unknown as Entries, context))) return;
							await tell(run.kind === "answered" ? "" : problemOf(run));
						},
					}),
				],
			}),
		]);
	});
	host.serve(
		GuideNow,
		(_params, _principal, _admitted, own) => {
			const harness = own.registry(SessionHarness);
			const settings = own.registry(SessionSettings);
			return {
				read: async (_args, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (known === null || known === undefined || !known.known || known.ended)
						throw invalid("args", "journal: this chat's work ended");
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
				constant(principal.kind === "server" ? allow({}) : deny("journal: the server only")),
		},
	);
	serveGuideTools(self, () => session);
});

/** Why a turn gave no answer. */
function problemOf({ reason, detail }: { readonly reason: string; readonly detail?: string }): string {
	if (reason === "aborted" || reason === "reset") return "You stopped the chat that reads your notes.";
	return (detail || reason).slice(0, 300);
}
