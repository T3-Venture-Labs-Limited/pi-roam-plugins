// Where the page is: the view of the switches thing at the top of this Pi, beside the coding app's sidebar. Someone who
// can't see that thing (let in on one project only) gets the same page as an app.

import { type IdOf, idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { homePath, useLinks, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { AutomationsApp, SwitchesKind } from "./contract.ts";
import { type Place, pageRoute } from "./route.ts";

/** The Pi's one switches thing: its id, `null` for a reader who can't see it, `undefined` until that is known. */
export function useSwitches(): SwitchesId | null | undefined {
	const things = useThings(PI_WORKSPACE, { kind: SwitchesKind });
	if (things.kind === "loading") return undefined;
	const [row] = things.kind === "ready" ? things.rows : [];
	return (row === undefined ? undefined : idOf(SwitchesKind, row)) ?? null;
}
type SwitchesId = IdOf<typeof SwitchesKind>;

const INFO = ["info"] as const;

/** Where the page's view is: `null` for a reader who can't see it there, `undefined` until that is known. */
export function useHome(): Home | null | undefined {
	const switches = useSwitches();
	const top = useWorkspace(PI_WORKSPACE, INFO);
	// An address names the place itself, never the alias.
	const workspace = top.kind === "ready" ? top.held.data.info.workspace : top.kind === "loading" ? undefined : null;
	return useMemo(() => {
		if (switches === null || workspace === null) return null;
		return switches === undefined || workspace === undefined ? undefined : { workspace, thing: switches };
	}, [switches, workspace]);
}
export type Home = { readonly workspace: WorkspaceId; readonly thing: SwitchesId };

/** The page at `place` in its view at `home`, for a link or a move. */
export function inPage(home: Home, place: Place) {
	return {
		target: { kind: "thing", ...home },
		to: { kind: "app", app: CodingApp, piece: pageRoute.format(place) },
	} as const;
}

/** The address of the page at a place, from wherever the reader is. */
export function usePageHref(): (place: Place) => string {
	const links = useLinks();
	const home = useHome();
	return (place) => {
		if (home === undefined || home === null) return homePath(pageRoute.format(place), AutomationsApp);
		const { target, to } = inPage(home, place);
		return links.href(target, to);
	};
}
