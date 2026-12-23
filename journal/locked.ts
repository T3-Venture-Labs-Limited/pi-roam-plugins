// A guide chat in its worker: its tools, and the gate that blocks every other. The gate is in every chat's worker and locks
// a conversation that began with the journal's request (`AskEntry`), for good: it reads the conversation itself, so nothing
// said there and no switch lifts it. What the agent says goes to the server under the worker's own session, which takes it
// from the chat at work alone.

import {
	type Context,
	type Ctx,
	type FacetSelf,
	invalid,
	obj,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, type EntryId, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { AskEntry, GuideKind } from "./contract.ts";
import { ANSWER, GuideChat, LOOK, PLAN, Plan, Written } from "./own.ts";
import { journalPlugin } from "./plugin.ts";

const TOOLS: readonly string[] = [PLAN, ANSWER, LOOK];

/** Whether a request may be this far from a conversation's start: an entry or two of Pi's own come first. */
const START = 20;

/** What the gate reads of a task's conversation. */
export type Entries = {
	entries(
		query: { readonly order: "ascending"; readonly maxEntryId?: EntryId },
		limit: number,
		cursor: undefined,
		context: Context,
	): Promise<{ readonly items: readonly { readonly kind: string }[] }>;
	readonly conversationId: unknown;
};

/** The conversations whose start was read, and whether they are locked: a start never changes. */
const known = new Map<unknown, boolean>();

/** Whether the conversation of `api` began with a request of the journal. */
export async function isLocked(api: Entries, context: Context): Promise<boolean> {
	const before = known.get(api.conversationId);
	if (before !== undefined) return before;
	const { items } = await api.entries({ order: "ascending" }, START, undefined, context);
	const locked = items.some(({ kind }) => kind === AskEntry.kind);
	// A young conversation may still get its request.
	if (locked || items.length === START) known.set(api.conversationId, locked);
	return locked;
}

/** The gate, for every conversation; one that can't be read is blocked, as a throw blocks. */
export const GATE = defineExtension({
	name: journalPlugin.id("lock"),
	hooks: [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (!(await isLocked(api as unknown as Entries, context))) return undefined;
				if (TOOLS.includes(call.name) && call.parent === undefined) return undefined;
				return { block: `This chat only answers with ${TOOLS.join(", ")}: no other tool works here.` };
			},
		}),
	],
});

/** Gives a guide chat its tools; `sessionOf` says whose worker this is. The server takes the one that was asked for. */
export function serveGuideTools(self: FacetSelf, sessionOf: () => SessionId | undefined): void {
	const told = (
		tell: (chat: Reference<typeof GuideChat>, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>,
		at: Context,
	) =>
		chord(async (ctx) => {
			const session = sessionOf();
			if (session === undefined) throw invalid("args", "journal: no chat here");
			await tell(await ctx.get(GuideChat, { session }), ctx);
		}, at);
	const plan = defineTool({
		name: PLAN,
		direct: true,
		description:
			"Gives the plan of the day you were asked to prepare. `story` and `exercise` are ids from the lists; `days` are the " +
			"dates of the notes that `why` and `opening` speak of. Leave `why` and `opening` empty where you have nothing true to say.",
		parameters: Plan,
		structuredOutputSchema: obj({}),
		execute: async (args, _api, context) => {
			await told((chat, ctx) => chat.plan(args, ctx), context);
			return answered({});
		},
	});
	const answer = defineTool({
		name: ANSWER,
		direct: true,
		description: "Gives your answer to what he wrote. `days` are the dates of the notes it speaks of, today's too.",
		parameters: Written,
		structuredOutputSchema: obj({}),
		execute: async (args, _api, context) => {
			await told((chat, ctx) => chat.answer(args, ctx), context);
			return answered({});
		},
	});
	const look = defineTool({
		name: LOOK,
		direct: true,
		description: "Gives the look back on his week. `days` are the dates of the notes it speaks of.",
		parameters: Written,
		structuredOutputSchema: obj({}),
		execute: async (args, _api, context) => {
			await told((chat, ctx) => chat.look(args, ctx), context);
			return answered({});
		},
	});
	thingHarness(self, GuideKind, (things) => (things.length === 0 ? {} : { tools: [plan, answer, look] }));
}
