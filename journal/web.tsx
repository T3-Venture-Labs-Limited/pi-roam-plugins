// The Journal on the page: its view and its mark in the sidebar, what a guide chat shows of its work, and the texts.

import { Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MenuBookIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { AskEntry, GuideKind, JournalKind, JournalView } from "./contract.ts";
import { messages } from "./messages.ts";
import { Journal } from "./page/journal.tsx";
import { DueMark, JournalButton } from "./page/rail.tsx";
import { journalRoute } from "./page/route.ts";
import { journalPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, JournalKind, {
		title: messages.message("title"),
		icon: MenuBookIcon,
		views: [
			{
				id: JournalView,
				title: messages.message("title"),
				area: "main",
				component: Journal,
				route: journalRoute,
				read: ["ready"],
			},
		],
	});
	thingPage(self, GuideKind, { title: messages.message("tickGuide"), icon: MenuBookIcon, views: [] });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: journalPlugin.id("open"), order: 2, component: JournalButton },
	]);
	self.contribute(CodingRailRows, [{ kind: JournalKind.name, line: DueMark }]);
	entryRenderer(self, AskEntry, ({ entry }) => <AskNote what={entry.data.what} />);
	self.contribute(Translations, messages.translations);
});

/** What a guide chat shows of its work: his notes aren't repeated there. */
function AskNote({ what }: { readonly what: "day" | "answer" | "look" }) {
	const { t } = useMessages(messages);
	return <Text>{t(({ day: "askDay", answer: "askAnswer", look: "askLook" } as const)[what])}</Text>;
}
