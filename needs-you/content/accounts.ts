// What Content knows of each side: whose accounts they are, where their files are, and Typefully's set. Fixed here, so
// nothing an agent says can lead to the other side's account.

import { join } from "node:path";
import { contentHome } from "../env.ts";
import type { TYPEFULLY_SETS } from "../places/composio.ts";
import { ACCOUNT_FILES, BRAND_KIT, TYPEFULLY } from "../profile.ts";
import type { Side } from "../sides.ts";

export { RADAR } from "../profile.ts";

export type Account = {
	/** Typefully's social set. */
	readonly set: (typeof TYPEFULLY_SETS)[number];
	/** What a draft's title begins with. */
	readonly title: string;
	/** The folder with the Playbook, the Feedback log and the Post log. */
	readonly folder: string;
	/** Where finished pictures go, for a day and a short name. */
	readonly pictures: (day: string, slug: string) => string;
	/** More voice rules, read when they are there; the Playbook wins over them. */
	readonly voice: readonly string[];
};

/** Composio's account for Typefully: one for both sets. */
export const TYPEFULLY_ACCOUNT = TYPEFULLY.account;

const inHome = (path: readonly string[]): string => join(contentHome(), ...path);

/** The accounts of `side`. */
export function accountOf(side: Side): Account {
	const { title, folder, pictures, voice } = ACCOUNT_FILES[side];
	return {
		set: TYPEFULLY.sets[side],
		title,
		folder: inHome(folder),
		pictures: (day, slug) => inHome(pictures(day, slug)),
		voice: voice.map(inHome),
	};
}

/** The brand kit for pictures: its styles, and the logos by the name a design uses. */
export const KIT = {
	styles: () => inHome(BRAND_KIT.styles),
	logos: {
		"logo-black": () => inHome(BRAND_KIT.logos["logo-black"]),
		"logo-white": () => inHome(BRAND_KIT.logos["logo-white"]),
	},
} as const;
