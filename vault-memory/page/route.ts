// The page's piece of the address: the tab, and what is open in it, so Back returns there and a reload shows it again.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export const TABS = ["wall", "map", "timeline", "settle"] as const;
export type Tab = (typeof TABS)[number];

/** `at`: the note on the Wall, the place on the Map, the question on To settle; `""`: the first, or the whole map. */
export type MemoryRoute = { readonly tab: Tab; readonly at: string };

const AT = /^[A-Za-z0-9_-]{1,200}$/;

export const memoryRoute: RouteShape<MemoryRoute> = {
	parse: ([tab, at = "", ...rest]) => {
		if (tab === undefined) return { value: { tab: "wall", at: "" }, inner: [] };
		if (!(TABS as readonly string[]).includes(tab) || rest.length > 0 || (at !== "" && !AT.test(at)))
			return undefined;
		return { value: { tab: tab as Tab, at }, inner: [] };
	},
	format: ({ tab, at }) => (at !== "" ? [tab, at] : tab === "wall" ? [] : [tab]),
};
