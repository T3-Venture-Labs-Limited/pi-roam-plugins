// OpenSpec on the page: the view beside a session's chat, what goes with its message box (`session.tsx`), and the app
// with its button in the coding app's sidebar.

import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, homePath, TaskAltIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { OpenSpecAppView } from "./app.tsx";
import { FoldersKind, OpenSpecApp } from "./contract.ts";
import { PlanningPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { openspecPlugin } from "./plugin.ts";
import { PlanningPaneView, WithComposer } from "./session.tsx";
import { appRoute, paneRoute } from "./spot.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: PlanningPane,
			title: messages.message("title"),
			icon: TaskAltIcon,
			component: PlanningPaneView,
			route: paneRoute,
		}),
	]);
	composerPart(self, { slot: "below", part: openspecPlugin.id("composer"), component: WithComposer });
	appView(self, {
		id: OpenSpecApp,
		title: messages.message("app"),
		icon: TaskAltIcon,
		component: OpenSpecAppView,
		route: appRoute,
	});
	self.contribute(CodingRailSections, [
		{
			slot: "header",
			part: openspecPlugin.id("rail"),
			order: 12,
			component: RailButton,
		},
	]);
	thingPage(self, FoldersKind, { title: messages.message("foldersTitle"), icon: TaskAltIcon, views: [] });
	self.contribute(Translations, messages.translations);
});

/** The app's button in the coding app's sidebar. */
function RailButton() {
	const { t } = useMessages(messages);
	return (
		<ButtonLink
			data-openspec-rail=""
			hierarchy="tertiary"
			href={homePath([], OpenSpecApp)}
			iconStart={<TaskAltIcon />}
		>
			{t("app")}
		</ButtonLink>
	);
}
