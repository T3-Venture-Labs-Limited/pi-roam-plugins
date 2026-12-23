// Automations on the page: the Automations page beside the coding app's sidebar (the switches thing's view) with its
// button there, an automation's title, icon, page and make form, the app the page was before, which sends its old
// addresses on, and a run's message in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { saidParts } from "@earendil-works/pi-roam/v1/harness";
import { appView, CalendarMonthIcon, type EntryRecord, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import "./web.css";
import { OldAddress } from "./app.tsx";
import { AUTOMATION_READ, AutomationScreen } from "./automation-view.tsx";
import { AUTOMATIONS_BUTTON, OwnRowMark } from "./coding.tsx";
import { AutomationKind, AutomationsApp, AutomationsView, AutomationView, RunEntry, SwitchesKind } from "./contract.ts";
import { AutomationMake } from "./make-form.tsx";
import { messages } from "./messages.ts";
import { RunNoteView } from "./note.tsx";
import { AutomationsPage } from "./page.tsx";
import { pageRoute } from "./route.ts";
import { SWITCHES_READ, SwitchesSettings } from "./switches-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, AutomationKind, {
		title: messages.message("kindTitle"),
		icon: CalendarMonthIcon,
		make: { component: AutomationMake },
		views: [
			{
				id: AutomationView,
				title: messages.message("view"),
				area: "main",
				component: AutomationScreen,
				read: AUTOMATION_READ,
			},
		],
	});
	thingPage(self, SwitchesKind, {
		title: messages.message("switchesTitle"),
		icon: CalendarMonthIcon,
		views: [
			{
				id: AutomationsView,
				title: messages.message("app"),
				area: "main",
				component: AutomationsPage,
				route: pageRoute,
			},
		],
		settings: { component: SwitchesSettings, read: SWITCHES_READ },
	});
	appView(self, {
		id: AutomationsApp,
		title: messages.message("app"),
		icon: CalendarMonthIcon,
		component: OldAddress,
		route: pageRoute,
		listed: false,
	});
	self.contribute(CodingRailSections, [AUTOMATIONS_BUTTON]);
	self.contribute(CodingRailRows, [{ kind: SwitchesKind.name, icon: OwnRowMark }]);
	entryRenderer(self, RunEntry, ({ entry, committed }) => (
		<RunNoteView note={entry.data} text={committed === undefined ? undefined : textOf(committed)} />
	));
	self.contribute(Translations, messages.translations);
});

/** What the model read of run message `entry`: what was said after the sender block. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "user" || typeof message.content === "string") return undefined;
	return saidParts(message.content, entry)
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("\n");
}
