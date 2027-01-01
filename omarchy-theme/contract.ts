// What the server tells a person's page: the Omarchy palette of the machine Pi runs on, live. Data only.

import { nul, obj, oneOf, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { omarchyThemePlugin } from "./plugin.ts";

const Hex = str({ pattern: "^#[0-9a-f]{6}$" });
const Family = str({ pattern: "^[A-Za-z0-9][A-Za-z0-9 .+-]{0,99}$" });

/** Resolved palette and optional desktop styling. Send names, never font files or executable theme code. */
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
	surface: union([Hex, nul()]),
	fill: union([Hex, nul()]),
	ui: union([Family, nul()]),
	mono: union([Family, nul()]),
	rounding: union([str({ pattern: "^([0-9]|[1-3][0-9]|40)$" }), nul()]),
});

/** The colours the page's are made from (see `Colors`). */
export type Colors = Static<typeof Colors>;

/** The palette of the Omarchy theme set now; `null` on a machine without Omarchy or while its theme can't be read. */
export const OmarchyPalette = omarchyThemePlugin.remote("palette", {
	version: 2,
	params: { finish: oneOf("palette", "full") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { colors: union([Colors, nul()]) },
});

/** Where a person's pages follow the Omarchy theme: in a browser on Pi's own machine, everywhere, or nowhere. */
export type Follow = "here" | "everywhere" | "off";

export const FOLLOWS: readonly Follow[] = ["here", "everywhere", "off"];

/** The person's choice, for all of their pages. */
export const FollowOmarchy = omarchyThemePlugin.preference<Follow>("follow", {
	version: 1,
	schema: oneOf("here", "everywhere", "off"),
	default: "here",
});
