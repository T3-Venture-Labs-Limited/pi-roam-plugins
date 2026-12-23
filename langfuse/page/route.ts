// The page's piece of the address: the tab, the week and what is picked in it, so Back returns there and a reload shows it.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { TROUBLES, type Trouble } from "../own.ts";

export const TABS = ["week", "wrong", "mark"] as const;
export type Tab = (typeof TABS)[number];

/** `back`: how many weeks ago; `kind`: only runs with this trouble (`""`: all). */
export type HealthRoute = { readonly tab: Tab; readonly back: number; readonly kind: Trouble | "" };
export const START: HealthRoute = { tab: "week", back: 0, kind: "" };
export const WEEKS_MAX = 60;

export const healthRoute: RouteShape<HealthRoute> = {
	parse: ([tab, back = "0", kind = "", ...rest]) => {
		if (tab === undefined) return { value: START, inner: [] };
		const weeks = Number(back);
		if (!(TABS as readonly string[]).includes(tab) || rest.length > 0 || !/^\d{1,2}$/.test(back) || weeks > WEEKS_MAX)
			return undefined;
		if (kind !== "" && !(TROUBLES as readonly string[]).includes(kind)) return undefined;
		return { value: { tab: tab as Tab, back: weeks, kind: kind as Trouble | "" }, inner: [] };
	},
	format: ({ tab, back, kind }) =>
		kind !== "" ? [tab, `${back}`, kind] : back > 0 ? [tab, `${back}`] : tab === "week" ? [] : [tab],
};
