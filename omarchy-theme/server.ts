// The Omarchy theme on the server: the palette set on this machine, followed once for every page, and the script that
// draws it before a page's first paint.

import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { FinishOmarchy } from "./appearance.ts";
import { type Colors, FollowOmarchy, OmarchyPalette } from "./contract.ts";
import { HEAD_SCRIPT } from "./remembered.ts";
import { followOmarchy, omarchyFolder } from "./watch.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [FollowOmarchy, FinishOmarchy]);
	self.contribute(PageHeadScripts, { source: HEAD_SCRIPT, when: "always" });
	host.serve(
		OmarchyPalette,
		({ finish }, _principal, _admitted, self) => {
			const colors = self.writable<Colors | null>(null);
			self.open(
				async () => followOmarchy(omarchyFolder(), (now) => colors.set(now ?? null), finish === "full"),
				(stop) => stop(),
			);
			return { colors: self.derive([colors], ([now]) => now) };
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("for people")) },
	);
});
