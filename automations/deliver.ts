// Takes one run to its session: a new one, or the one its automation wakes. Every step may be done again after a stop
// (an apply, a restart, a crash) and the run still happens once: the session's make is written down before it begins and
// found again by its name and the time in its id, and the message goes with the run's own id, which the session's
// worker takes once.

import {
	type Caller,
	type Ctx,
	idOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	reportWarning,
	SelectionList,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { checkMakes, checkRights, checkWake, homeOf, placeNow } from "./access.ts";
import { RunEntry, type RunNote } from "./contract.ts";
import { errorText } from "./engine/util.ts";
import { startingModel } from "./models.ts";
import { messageId } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import type { AutomationsStore, PendingRun, StoredAutomation } from "./store.ts";

/** How long a session may take to take a run's message: its worker starts, its models load. */
const SEND_MS = 90_000;

/** Every live session of the Pi, for finding one whose make was cut off right after its commit. */
export const LiveSessions = automationsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** What a delivery works with: the store, the server's scope, and where the automation lives. */
export type Delivery = {
	readonly store: Reference<typeof AutomationsStore>;
	readonly root: Ctx<PiRoamPrincipal>;
	readonly run: PendingRun;
	/** Where it lives now; `undefined`: nowhere live (removed, or its place archived). */
	readonly workspace: WorkspaceId | undefined;
};

/** Tells whoever sits at the server's machine that a run failed (`desktopNotify`). */
export type Notify = (title: string, body: string) => void;

/** Delivers a run and settles it, a failure told to `notify`; rejects only when `root` ends, the run then still pending. */
export async function deliver({ store, root, run, workspace }: Delivery, notify: Notify): Promise<void> {
	const at = { automation: run.automation, run: run.row.run };
	const skip = async (reason: string) => {
		await store.settle({ ...at, status: "skipped", reason, error: "" }, root);
	};
	if (workspace === undefined) return skip("gone");
	const [row] = (await store.automations.one.page({ automation: run.automation }, 1, root)).items;
	const message = await store.message(at, root);
	if (row === undefined || message === null) return skip("gone");
	try {
		await send({ store, root, run, workspace }, row, message.title, message.text, message.note as RunNote);
		await store.settle({ ...at, status: "delivered", reason: "", error: "" }, root);
	} catch (error) {
		// The server or this code is stopping: the run stays pending and goes on with the next.
		if (root.abortSignal?.aborted === true) throw error;
		const { off } = await store.settle(
			{ ...at, status: "failed", reason: "", error: errorText(error).slice(0, 500) },
			root,
		);
		const { name } = message.note as RunNote;
		const why = errorText(error).slice(0, 200);
		if (off)
			notify(`Automation switched off: ${name}`, `${why} (3 failed runs in a row; switch it on again on its page)`);
		else notify(`Automation run failed: ${name}`, why);
		if (off) reportWarning(`automations: "${message.title}" was switched off after 3 failed runs`, root);
	}
}

async function send(
	{ store, root, run, workspace }: Delivery & { readonly workspace: WorkspaceId },
	row: StoredAutomation,
	title: string,
	text: string,
	note: RunNote,
): Promise<void> {
	await checkRights(workspace, row.settings, row.actsAs, root);
	const session = await sessionFor({ store, root, run, workspace }, row, title);
	const bounded = withAbortSignal(AbortSignal.timeout(SEND_MS), root);
	try {
		const control = await root.get(SessionControl, { session });
		try {
			await control.send(
				{
					text,
					author: { kind: "plugin", plugin: automationsPlugin.name, name: `Automation: ${note.name}` },
					entry: { kind: RunEntry.kind, data: note },
					requestId: messageId(run.automation, run.row.run),
					whenBusy: "followUp",
				},
				bounded,
			);
		} finally {
			control.release();
		}
	} catch (error) {
		if (bounded.abortSignal?.aborted === true && root.abortSignal?.aborted !== true)
			throw invalid("args", `automations: the session did not take the message in ${SEND_MS / 1000} s`);
		throw error;
	}
}

/** The session a run goes to: the one it has, the one its automation wakes, or a new one. */
async function sessionFor(
	{ store, root, run, workspace }: Delivery & { readonly workspace: WorkspaceId },
	row: StoredAutomation,
	title: string,
): Promise<SessionId> {
	const at = { automation: run.automation, run: run.row.run };
	// Made or chosen before a stop: the same one again.
	if (run.row.session !== "") return run.row.session;
	const { target } = row.settings;
	const home = await homeOf(workspace, root);
	const keep = target.session === "one";
	if (keep && home.session !== undefined) {
		await store.goesTo({ ...at, session: home.session, keep, model: null }, root);
		return home.session;
	}
	if (keep && row.session !== "" && (await placeNow(row.session, root))?.kind === SessionWorkspace.name) {
		await checkWake(row.session, row.actsAs, root);
		if (!sameModel(target.model, row.sessionModel))
			await setModel(row.session, target.model ?? (await startingModel(home.sessionsIn, root)), root);
		await store.goesTo({ ...at, session: row.session, keep, model: target.model }, root);
		return row.session;
	}
	await checkMakes(home.sessionsIn, row.actsAs, root);
	const session =
		(run.making > 0 ? await madeBefore(store, home.sessionsIn, title, run.making, root) : undefined) ??
		(await make(store, at, { workspace: home.sessionsIn, title, row }, root));
	await store.goesTo({ ...at, session, keep, model: target.model }, root);
	return session;
}

async function make(
	store: Reference<typeof AutomationsStore>,
	at: { readonly automation: StoredAutomation["automation"]; readonly run: string },
	{
		workspace,
		title,
		row,
	}: { readonly workspace: WorkspaceId; readonly title: string; readonly row: StoredAutomation },
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const { model, location } = row.settings.target;
	const starts = model ?? (await startingModel(workspace, root));
	await store.making(at, root);
	const { workspace: session } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace,
			name: title,
			input: {
				model: starts,
				...(location === null ? {} : { location: { kind: "folder", location } }),
			},
			// Made for whoever set the automation: the sessions plugin asks the folder's machine about them.
			by: sourceOf(row.actsAs),
		},
		root,
	);
	return sessionOf(session);
}

/** `caller` as a make's source. */
function sourceOf(caller: Caller) {
	return caller.kind === "server" ? ({ kind: "plugin", plugin: automationsPlugin.name } as const) : caller;
}

/**
 * The session a make that began at `since` had committed when it was cut off: named `title` right in `workspace`, its
 * id's time not before that (ids sort by when they were made), and no run's yet.
 */
async function madeBefore(
	store: Reference<typeof AutomationsStore>,
	workspace: WorkspaceId,
	title: string,
	since: number,
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId | undefined> {
	const list = await root.get(SelectionList, {
		screen: automationsPlugin.id("made-before"),
		selection: LiveSessions.name,
		workspace,
	});
	const followed = await list.list.watch(root);
	followed.start(async () => {});
	try {
		for (;;) {
			const { rows, moreAfter } = followed.value;
			for (const row of rows) {
				// A Selection of a workspace kind: each row's key is its workspace's id.
				const session = sessionOf(row.row as WorkspaceId);
				const made = madeAt(session);
				if (row.name !== title || made === undefined || made < since - 1_000) continue;
				if (!(await store.knows({ session }, root))) return session;
			}
			if (!moreAfter) return undefined;
			await list.more(root);
		}
	} finally {
		await followed.stop();
		list.release();
	}
}

/** When a UUIDv7 `id` was made (epoch ms), `undefined` for another id. */
function madeAt(id: string): number | undefined {
	const match = /^(?:.*_)?([0-9a-f]{8})-([0-9a-f]{4})-7/.exec(id);
	return match === null ? undefined : Number.parseInt(`${match[1]}${match[2]}`, 16);
}

/** Gives session `session`'s main conversation `model`. */
async function setModel(session: SessionId, model: ModelChoice, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const things = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const { rows } = await until(things.list, (list) => list.rows.length > 0, root);
	things.release();
	const agentThing = idOf(AgentKind, rows[0]!);
	if (agentThing === undefined) return;
	const agent = await root.get(AgentKind.contract, { workspace: session, thing: agentThing });
	try {
		const conversation = agent.main.value;
		await withTicks(agent, "configure")!.setModel(
			{ model, ...(conversation === null ? {} : { conversation }) },
			root,
		);
	} finally {
		agent.release();
	}
}

/** Whether two model choices are one. */
function sameModel(one: ModelChoice | null, other: ModelChoice | null): boolean {
	if (one === null || other === null) return one === other;
	return one.provider === other.provider && one.model === other.model && one.thinking === other.thinking;
}
