// The Omarchy theme on the page: what draws it, and the person's choice of where, beside Pi's own Theme.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	preferenceView,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { FOLLOWS, FollowOmarchy } from "./contract.ts";
import { OmarchyThemeHold } from "./hold.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	pageHold(self, OmarchyThemeHold);
	preferenceView(self, {
		preference: FollowOmarchy,
		title: messages.message("follow"),
		description: messages.message("followHint"),
		// The chrome's own group, where Theme is.
		group: { namespace: "pi.chrome", key: "appearance", params: [] },
		component: FollowPicker,
	});
	self.contribute(Translations, messages.translations);
});

/** The choice, saved at once, a refusal under it. */
function FollowPicker(named: PreferenceControlProps) {
	const [follow, set] = usePreference(FollowOmarchy);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": FollowOmarchy.name }}
			onPick={set}
			options={FOLLOWS.map((value) => ({ value, label: t(value) }))}
			value={follow}
			{...named}
		/>
	);
}
