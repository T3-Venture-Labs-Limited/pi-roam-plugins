// The plugin on the page: its own page with its button, the row under answers, and the switch of a place.

import "./page/rail.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, Components, componentOf, type ThingViewProps, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { AnswerFoot } from "@earendil-works/pi-roam/v1/web/transcript";
import { HealthPage, RECORD_SWITCHES, ReaderKind, RecordKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { Foot } from "./page/foot.tsx";
import { Health } from "./page/health.tsx";
import { HealthIcon } from "./page/icon.tsx";
import { OwnRowMark, RailButton } from "./page/rail.tsx";
import { type HealthRoute, healthRoute } from "./page/route.ts";
import { langfusePlugin } from "./plugin.ts";

const title = messages.message("title");
const View = ({ route }: ThingViewProps<typeof HealthPage, readonly ["ready"], HealthRoute>) => (
	<Health route={route} />
);

export default defineFacet((_host, self) => {
	thingPage(self, HealthPage, {
		title,
		icon: HealthIcon,
		views: [
			{
				id: langfusePlugin.view("health"),
				title,
				area: "main",
				component: View,
				route: healthRoute,
				read: ["ready"],
			},
		],
	});
	thingPage(self, ReaderKind, { title: messages.message("tickUse"), icon: HealthIcon, views: [] });
	switchesPage(self, RecordKind, {
		title: messages.message("switchTitle"),
		icon: HealthIcon,
		makeRow: CheckRow,
		note: messages.message("switchNote"),
		hiddenLine: messages.message("switchHidden"),
		switches: RECORD_SWITCHES,
		labels: { record: { label: messages.message("record"), line: messages.message("recordLine") } },
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: langfusePlugin.id("open"), order: 5.5, component: RailButton },
	]);
	self.contribute(CodingRailRows, [{ kind: HealthPage.name, icon: OwnRowMark }]);
	self.contribute(Components, [componentOf(AnswerFoot, Foot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
