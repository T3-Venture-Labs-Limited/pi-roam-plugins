// The page's piece of the address: the open tab, so a reload and Back find it.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The tabs of the page. */
export type JournalRoute = "today" | "board";

export const journalRoute: RouteShape<JournalRoute> = {
	parse: ([tab, ...rest]) => {
		if (tab === undefined) return { value: "today", inner: [] };
		return tab === "board" && rest.length === 0 ? { value: "board", inner: [] } : undefined;
	},
	format: (tab) => (tab === "board" ? ["board"] : []),
};
