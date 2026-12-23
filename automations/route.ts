// The page's piece of the address: the tab, the calendar's period, the log's filters. So a reload, a bookmark and Back
// show the same. The start is the calendar's week of today; anything malformed is refused.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { AutomationId, LogFilter } from "./contract.ts";

/** What the page shows. */
export type Place =
	| {
			readonly tab: "calendar";
			readonly view: "week" | "month";
			/** A day of the period, the chosen one where a day is chosen; none: today. */
			readonly date?: string | undefined;
	  }
	| { readonly tab: "runs"; readonly filter: LogFilter }
	| { readonly tab: "all" };

/** The page's tabs, in their order. */
export const TABS = ["calendar", "runs", "all"] as const;

/** Where the page starts. */
export const START: Place = { tab: "calendar", view: "week" };

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ID = /^[0-9A-Za-z_-]{1,64}$/;
const FROM = ["schedule", "webhook", "file", "hand"] as const;

/** One filter of the log from its segment, `undefined` for none. */
function filterOf(segment: string): LogFilter | undefined {
	if (segment === "failed" || segment === "skipped") return { outcome: segment };
	const [, name, value] = /^(by|on|of)-(.+)$/.exec(segment) ?? [];
	if (name === "by") {
		const from = FROM.find((each) => each === value);
		return from === undefined ? undefined : { from };
	}
	if (name === "on" && DATE.test(value!)) return { date: value! };
	// Any text: it is looked up among the reader's own, and an unknown one shows nothing.
	if (name === "of" && ID.test(value!)) return { automation: value as AutomationId };
	return undefined;
}

export const pageRoute: RouteShape<Place> = {
	parse: ([tab, ...rest]) => {
		const at = (value: Place) => ({ value, inner: [] });
		if (tab === undefined) return at(START);
		if (tab === "all") return rest.length === 0 ? at({ tab }) : undefined;
		if (tab === "runs") {
			const filters = rest.map(filterOf);
			if (filters.some((each) => each === undefined)) return undefined;
			return at({ tab, filter: Object.assign({}, ...filters) as LogFilter });
		}
		const [view, date, ...more] = rest;
		if (tab !== "calendar" || (view !== "week" && view !== "month") || more.length > 0) return undefined;
		if (date !== undefined && !DATE.test(date)) return undefined;
		return at({ tab, view, date });
	},
	format: (place) => {
		if (place.tab === "all") return ["all"];
		if (place.tab === "runs") {
			const { outcome, from, date, automation } = place.filter;
			return [
				"runs",
				...(outcome === undefined ? [] : [outcome]),
				...(from === undefined ? [] : [`by-${from}`]),
				...(date === undefined ? [] : [`on-${date}`]),
				...(automation === undefined ? [] : [`of-${automation}`]),
			];
		}
		const { view, date } = place;
		if (view === "week" && date === undefined) return [];
		return ["calendar", view, ...(date === undefined ? [] : [date])];
	},
};
