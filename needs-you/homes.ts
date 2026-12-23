// Where the pages live: an Inbox and a Content page in his folder "Personal", and in "Company". Each is made once and found again by its key, so
// he can move it. Without such a folder it is made at the top: he always has them all.

import {
	type Ctx,
	contribute,
	type FacetHost,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	SelectionList,
	sleep,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { makeThing, ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { CompanyContent, CompanyInbox, Folders, Pages, PersonalContent, PersonalInbox } from "./contract.ts";
import { needsPlugin } from "./plugin.ts";

const LIST_MS = 20_000;

/** Makes the pages that aren't there, at the start. */
export function serveHomes(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [Folders, Pages]);
	contribute(host, needsPlugin.id("homes"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) =>
			runtime.value.host.root(async (root) => {
				try {
					await settle(root);
				} catch (error) {
					if (root.abortSignal?.aborted === true) throw error;
					reportError("needs-you: making the pages", error, root);
				}
			}, ctx),
		);
	});
}

async function settle(root: Ctx<PiRoamPrincipal>): Promise<void> {
	const things = await root.get(Things, {});
	const pi = await things.pi({}, root);
	const folders = await named(root);
	const at = (folder: string, name: string, key: string) => ({
		workspace: folders.get(folder) ?? pi,
		name,
		input: {},
		key,
		by: { kind: "plugin", plugin: needsPlugin.name } as const,
	});
	await makeThing(things, PersonalInbox, at("personal", "Inbox", "inbox"), root);
	await makeThing(things, CompanyInbox, at("company", "Company Inbox", "inbox"), root);
	await makeThing(things, PersonalContent, at("personal", "Content", "content"), root);
	await makeThing(things, CompanyContent, at("company", "Company Content", "content"), root);
}

/** The folders right below the top, by their name in small letters. */
async function named(root: Ctx<PiRoamPrincipal>): Promise<ReadonlyMap<string, WorkspaceId>> {
	const live = await listed(root);
	try {
		const soon = withAbortSignal(AbortSignal.timeout(LIST_MS), root);
		// The list comes a page at a time.
		let { rows, moreAfter } = await until(live.list, () => true, soon);
		while (moreAfter) {
			const before = rows.length;
			await live.more(soon);
			({ rows, moreAfter } = await until(live.list, (list) => list.rows.length > before || !list.moreAfter, soon));
		}
		return new Map(rows.map(({ name, row }) => [name.trim().toLowerCase(), row as WorkspaceId]));
	} finally {
		live.release();
	}
}

/** The list, held in `root`; while the plugin loads its Selection may not be registered yet, for a moment. */
async function listed(root: Ctx<PiRoamPrincipal>): Promise<Reference<typeof SelectionList>> {
	const screen = needsPlugin.id("homes");
	for (;;) {
		try {
			return await root.get(SelectionList, { screen, selection: Folders.name, workspace: PI_WORKSPACE });
		} catch (error) {
			if (!isChordError(error, "forbidden")) throw error;
			await sleep(50, root);
		}
	}
}
