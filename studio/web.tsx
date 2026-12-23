// The studio on the page: its view beside the sidebar with its button there, its Settings, the pane beside a session, the
// tools' cards and a finished job's message; and the app it was before, which sends its old addresses on.
import "./web.css";
import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, ImageIcon, thingPage, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { JobEndedNote, STUDIO_CARDS } from "./card.tsx";
import { JobEndedEntry, StudioApp, StudioKind, StudioView } from "./contract.ts";
import { messages } from "./messages.ts";
import { studioRoute } from "./place.ts";
import { studioPlugin } from "./plugin.ts";
import { SETTINGS_READ, StudioSettings } from "./settings.tsx";
import { inStudio, OldAddress, StudioMainView, StudioPaneView, useStudio } from "./studio-view.tsx";
import { StudioPane } from "./web-plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, StudioKind, {
		title: messages.message("kindTitle"),
		icon: ImageIcon,
		views: [
			{
				id: StudioView,
				title: messages.message("app"),
				area: "main",
				component: StudioMainView,
				route: studioRoute,
			},
		],
		settings: { component: StudioSettings, read: SETTINGS_READ },
	});
	appView(self, {
		id: StudioApp,
		title: messages.message("app"),
		icon: ImageIcon,
		component: OldAddress,
		route: studioRoute,
		listed: false,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: studioPlugin.id("open"), order: 7, component: RailButton },
	]);
	self.contribute(CodingRailRows, [{ kind: StudioKind.name, icon: OwnRowMark }]);
	self.contribute(SessionParts, [
		sidePart({
			token: StudioPane,
			title: messages.message("pane"),
			icon: ImageIcon,
			component: StudioPaneView,
			route: studioRoute,
		}),
	]);
	for (const { tool, card } of STUDIO_CARDS) toolCard(self, tool, card);
	entryRenderer(self, JobEndedEntry, ({ entry }) => <JobEndedNote ended={entry.data} />);
	self.contribute(Translations, messages.translations);
});

/** Studio's button in the sidebar, after Automations and Memory, for everyone let in on the studio. */
export function RailButton() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const studio = useStudio();
	if (studio.kind !== "ready") return null;
	const { target, to } = inStudio(studio, {});
	return (
		<ButtonLink data-studio-rail="" hierarchy="tertiary" href={links.href(target, to)} iconStart={<ImageIcon />}>
			{t("app")}
		</ButtonLink>
	);
}

/** Marks the studio's own row in the sidebar, which has the button already: `web.css` hides it. */
function OwnRowMark() {
	return <span data-studio-own-row="" />;
}
