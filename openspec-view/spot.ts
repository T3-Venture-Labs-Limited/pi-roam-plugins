// Where a project's view is, as its piece of the address: a list, and in it the change or spec open, at one of its
// files. The app's piece starts with the project's folder, as one segment; the view beside a chat names a folder only
// where it is not the chat's own.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The lists of a project. */
export type ListName = "active" | "archived" | "specs";

/** Where a project's view is: a list, the item open in it (a change's name, an archive folder's, a spec's), its part. */
export type SpotValue = { readonly list: ListName; readonly item?: string; readonly part?: string };

/** Where a view starts: the open changes. */
export const START: SpotValue = { list: "active" };

const LISTS: readonly ListName[] = ["active", "archived", "specs"];

/** A project view's piece: `[]` for the start. */
export const spotRoute: RouteShape<SpotValue | undefined> = {
	parse: (segments) => {
		const [name, item, part] = segments;
		if (name === undefined) return { value: undefined, inner: [] };
		const list = LISTS.find((each) => each === name);
		if (list === undefined || segments.length > 3) return undefined;
		if (item === undefined) return { value: { list }, inner: [] };
		return { value: { list, item: decoded(item), ...(part === undefined ? {} : { part }) }, inner: [] };
	},
	format: (spot) => {
		if (spot === undefined) return [];
		if (spot.item === undefined) return spot.list === "active" ? [] : [spot.list];
		return [spot.list, encoded(spot.item), ...(spot.part === undefined ? [] : [spot.part])];
	},
};

/** The app's piece: a project's folder and where its view is; none: every project. */
export type AppSpot = { readonly folder: string; readonly spot?: SpotValue };

/** The app's route. */
export const appRoute: RouteShape<AppSpot | undefined> = {
	parse: (segments) => {
		const [folder, ...rest] = segments;
		if (folder === undefined) return { value: undefined, inner: [] };
		const path = decoded(folder);
		const spot = spotRoute.parse(rest);
		if (spot === undefined || !path.startsWith("/")) return undefined;
		return { value: { folder: path, ...(spot.value === undefined ? {} : { spot: spot.value }) }, inner: [] };
	},
	format: (value) => (value === undefined ? [] : [encoded(value.folder), ...spotRoute.format(value.spot)]),
};

/** Where the view beside a chat is; `folder`: in the project of that folder instead of the chat's own. */
export type PaneSpot = SpotValue & { readonly folder?: string };

/** The segment before a folder that is not the chat's own. */
const IN = "in";

/** The route of the view beside a chat. */
export const paneRoute: RouteShape<PaneSpot | undefined> = {
	parse: (segments) => {
		if (segments[0] !== IN) return spotRoute.parse(segments);
		const other = appRoute.parse(segments.slice(1));
		if (other?.value === undefined) return undefined;
		return { value: { ...(other.value.spot ?? START), folder: other.value.folder }, inner: [] };
	},
	format: (spot) => {
		if (spot?.folder === undefined) return spotRoute.format(spot);
		const { folder, ...rest } = spot;
		return [IN, ...appRoute.format({ folder, spot: rest })];
	},
};

/** `text` as one segment: its slashes written `~`, a `~` of its own `~~`. */
function encoded(text: string): string {
	return text.replaceAll("~", "~~").replaceAll("/", "~.");
}

/** What `encoded` made `segment` of. */
function decoded(segment: string): string {
	return segment.replace(/~([~.])/g, (_whole, mark: string) => (mark === "~" ? "~" : "/"));
}
