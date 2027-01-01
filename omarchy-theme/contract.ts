// What the server tells a person's page: the Omarchy palette of the machine Pi runs on, live. Data only.

import { nul, obj, oneOf, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { omarchyThemePlugin } from "./plugin.ts";

const Hex = str({ pattern: "^#[0-9a-f]{6}$" });

/** The colours the page's are made from, each `#rrggbb`. */
export const Colors = obj({
	background: Hex,
	foreground: Hex,
	accent: Hex,
	red: Hex,
	orange: Hex,
	yellow: Hex,
	green: Hex,
	cyan: Hex,
	blue: Hex,
	magenta: Hex,
	brown: Hex,
	muted: Hex,
});

/** The colours the page's are made from (see `Colors`). */
export type Colors = Static<typeof Colors>;

/** The palette of the Omarchy theme set now; `null` on a machine without Omarchy or while its theme can't be read. */
export const OmarchyPalette = omarchyThemePlugin.remote("palette", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { colors: union([Colors, nul()]) },
});

/** Where a person's pages follow the Omarchy theme: by address, by browser, everywhere, or nowhere. */
export type Follow = "here" | "linux" | "everywhere" | "off";

export const FOLLOWS: readonly Follow[] = ["here", "linux", "everywhere", "off"];

/** The person's choice, for all of their pages. */
export const FollowOmarchy = omarchyThemePlugin.preference<Follow>("follow", {
	version: 2,
	schema: oneOf("here", "linux", "everywhere", "off"),
	default: "here",
	migrate: (old) => (old === "everywhere" || old === "off" ? old : "here"),
});
