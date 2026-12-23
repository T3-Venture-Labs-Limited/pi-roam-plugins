// The locked chats the plugin makes for its agents, whatever they work on: which model, a new Private chat for each
// batch, how one ended, and putting them away. What an agent may do in one is `locked.ts`.

import {
	type Ctx,
	type EpochMs,
	invalid,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ContentKind, DraftingKind } from "./contract.ts";
import { now, timeZone } from "./env.ts";
import { DraftingNow } from "./own.ts";
import { needsPlugin } from "./plugin.ts";

/** The model he starts with: Sonnet 5.6 of his Anthropic account. */
const FIRST_MODEL = { provider: "Anthropic", model: "claude-sonnet-5-6", name: "Sonnet 5.6" } as const;

/** How long a chat stays in the sidebar at least once its work ended: he never needs to open one. */
const SHOWN_MS = 60_000;
/** When a chat goes for good, with the messages in it. */
const KEEP_MS = 14 * 24 * 60 * 60 * 1_000;
const SEND_MS = 120_000;
/** How long a chat may take to say how it stands. */
const ASK_MS = 20_000;

/** The model to use now; refused when it isn't offered. `chosen`: his choice, `null` for the first one. */
export async function modelNow(
	chosen: ModelChoice | null,
	thinking: ModelChoice["thinking"],
	pi: WorkspaceId,
	root: Ctx<PiRoamPrincipal>,
): Promise<ModelChoice> {
	const models = await root.get(SessionModels, { workspace: pi, agents: "new" });
	try {
		await until(models.complete, (complete) => complete, withAbortSignal(AbortSignal.timeout(20_000), root));
		const offered = await models.list!({}, root);
		if (chosen !== null) {
			const there = offered.some(
				({ provider, models: own }) =>
					provider === chosen.provider && own.some(({ model }) => model === chosen.model),
			);
			if (!there)
				throw invalid("args", `${chosen.model} isn't offered any more: pick another model in the settings.`);
			return chosen;
		}
		for (const { provider, providerName, models: own } of offered) {
			const first = own.find(({ model }) => model === FIRST_MODEL.model);
			if (providerName === FIRST_MODEL.provider && first !== undefined)
				return { provider, model: first.model, thinking };
		}
		throw invalid("args", `${FIRST_MODEL.name} of your Anthropic account isn't there: pick a model in the settings.`);
	} finally {
		models.release();
	}
}

/** A new Private chat for one batch, named `title` with the day and time: what an earlier one was given is never in it. */
export async function newChat(
	title: string,
	kind: typeof DraftingKind | typeof ContentKind,
	choice: ModelChoice,
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const things = await root.get(Things, {});
	const pi = await things.pi({}, root);
	const time = Temporal.Instant.fromEpochMilliseconds(now()).toZonedDateTimeISO(timeZone());
	const day = time.toLocaleString("en-GB", { day: "numeric", month: "long" });
	const name = `${title} ${day}, ${time.toPlainTime().toString({ smallestUnit: "minute" })}`;
	const by = { kind: "plugin", plugin: needsPlugin.name } as const;
	const { workspace } = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace: pi, name, input: { model: choice, shared: false, location: null }, by },
		root,
	);
	// Its tools: it is used only once they are there.
	await makeThing(things, kind as typeof DraftingKind, { workspace, name: title, input: {}, by }, root);
	return sessionOf(workspace);
}

/** Gives chat `session` its one message, from the plugin; `name` is what it calls itself, `entry` what the lock goes by. */
export async function firstMessage(
	session: SessionId,
	name: string,
	entry: { readonly kind: string; readonly data: { readonly count: number } },
	text: string,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const control = await root.get(SessionControl, { session });
	try {
		await control.send(
			{
				text,
				author: { kind: "plugin", plugin: needsPlugin.name, name },
				entry,
				requestId: `needs-you:${uuidv7()}`,
			},
			withAbortSignal(AbortSignal.timeout(SEND_MS), root),
		);
	} finally {
		control.release();
	}
}

/** Whether chat `session` is there, not put away. */
export async function isThere(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const things = await root.get(Things, {});
	return (await things.factsOf({ rows: [session as unknown as WorkspaceId] }, root)).length > 0;
}

/** How chat `session` ended (`""`: well), asked of itself; `undefined`: it still works, or can't say. */
export async function endOf(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	try {
		const chat = await root.get(DraftingNow, { session });
		try {
			const { working, problem } = await chat.read({}, withAbortSignal(AbortSignal.timeout(ASK_MS), root));
			return working ? undefined : problem;
		} finally {
			chat.release();
		}
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		reportError("needs-you: a locked chat could not be asked", error, root);
		return undefined;
	}
}

/** A chat the plugin made. */
export type Round = { readonly session: SessionId; readonly at: EpochMs; readonly archived: boolean };

/** Puts chats away once their work ended (`busy`: the one still at it), and deletes those of 14 days ago. */
export async function putAway(
	rounds: readonly Round[],
	busy: SessionId | undefined,
	gone: (round: { session: SessionId; archived: boolean }) => Promise<unknown>,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const at = now();
	const due = rounds.filter(
		({ session, archived, at: made }) => session !== busy && made <= at - (archived ? KEEP_MS : SHOWN_MS),
	);
	if (due.length === 0) return;
	const things = await root.get(Things, {});
	const above = await root.get(Workspace, { workspace: await things.pi({}, root) });
	try {
		await until(above.state, () => withTicks(above, "move") !== undefined, root);
		const move = withTicks(above, "move")!;
		for (const { session, at: made } of due) {
			const old = made <= at - KEEP_MS;
			try {
				if (old) await move.removeWorkspace({ workspace: session }, root);
				else await move.archiveWorkspace({ workspace: session, archived: true }, root);
				await gone({ session, archived: !old });
			} catch (error) {
				if (root.abortSignal?.aborted === true) throw error;
				reportError("needs-you: a locked chat could not be put away", error, root);
				// He may have deleted it himself.
				const known =
					(await isThere(session, root)) || (await things.archivedOf({ workspaces: [session] }, root)).length > 0;
				if (!known) await gone({ session, archived: false });
			}
		}
	} finally {
		above.release();
	}
}
