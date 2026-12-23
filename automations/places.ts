// Where every automation lives (`AutomationPlaces`), live, on the server: the things layer's own list of them, held as
// the server. An automation in an archived place is in no live list, so it doesn't run until its place is restored.

import {
	arr,
	type Ctx,
	type FacetHost,
	idOf,
	isChordError,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	SelectionList,
	type SelectionRow,
	type Static,
	sleep,
	str,
	type ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { AutomationId, AutomationKind } from "./contract.ts";
import { followed } from "./followed.ts";
import { automationsPlugin } from "./plugin.ts";

/** Every live automation of the Pi, in id order. */
const LiveAutomations = automationsPlugin.selection("live", {
	kinds: [AutomationKind],
	depth: "everything",
	sort: [],
});

/** An automation, its name and the place it lives in. */
export const Placed = obj({ automation: AutomationId, name: str(), workspace: WorkspaceId });

/** An automation and where it lives (see `Placed`). */
export type Placed = Static<typeof Placed>;

/** Where every live automation lives (see the file's head). */
export const AutomationPlaces = automationsPlugin.local("places", {
	version: 1,
	params: {},
	members: { list: arr(Placed) },
});

/** Serves `AutomationPlaces` on `host`. */
export function servePlaces(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [LiveAutomations]);
	host.serve(AutomationPlaces, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			list: self.follow(
				followed<Placed[]>(
					() => runtime.value.host,
					"where automations live",
					async (root, tell) => {
						const live = await listed(root);
						const rows = await live.list.watch(root);
						// Told only once whole: an automation not listed yet is not one that is gone. The list comes a page at a time.
						const show = async () => {
							if (rows.value.moreAfter) await live.more(root);
							else tell(rows.value.rows.flatMap(placedOf));
						};
						rows.start(show);
						await show();
						return () => rows.stop();
					},
				),
			),
		};
	});
}

/**
 * The live list, held in `root`. While the plugin loads, this object may be asked for before the things layer took the
 * Selection it registers beside it: denied as unknown until then, a moment.
 */
async function listed(root: Ctx<PiRoamPrincipal>): Promise<Reference<typeof SelectionList>> {
	const screen = automationsPlugin.id("places");
	for (;;) {
		try {
			return await root.get(SelectionList, { screen, selection: LiveAutomations.name, workspace: PI_WORKSPACE });
		} catch (error) {
			if (!isChordError(error, "forbidden")) throw error;
			await sleep(50, root);
		}
	}
}

/** A row of the live list as an automation's place. */
function placedOf(row: SelectionRow): Placed[] {
	// The Selection lists this thing kind alone: each row's key is a thing's id.
	const automation = idOf(AutomationKind, { thing: row.row as ThingId, kind: row.kind });
	return automation === undefined ? [] : [{ automation, name: row.name, workspace: row.parent }];
}
