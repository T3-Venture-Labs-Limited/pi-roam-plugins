// The Inboxes on the page: their view and their number in the sidebar, what the drafting chat shows of a batch, and the
// texts.

import "./page/rail.css";
import { Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { EditSquareIcon, ForumIcon, type ThingViewProps, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	BatchEntry,
	CONTENT_ENTRIES,
	CONTENT_VIEWS,
	CompanyContent,
	CompanyInbox,
	ContentKind,
	DraftingKind,
	LessonsEntry,
	OldPage,
	PersonalContent,
	PersonalInbox,
	VIEWS,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { Content } from "./page/content/content.tsx";
import { Inbox } from "./page/inbox.tsx";
import { Buttons, Count, IdeasCount, OldRowMark } from "./page/rail.tsx";
import { type InboxRoute, inboxRoute } from "./page/route.ts";
import { needsPlugin } from "./plugin.ts";

/** What a thing itself is read for: nothing but that it is there. */
const THERE = ["ready"] as const;

export default defineFacet((_host, self) => {
	const view = { title: messages.message("title"), area: "main", route: inboxRoute, read: THERE } as const;
	const look = { title: messages.message("title"), icon: ForumIcon };
	thingPage(self, PersonalInbox, { ...look, views: [{ ...view, id: VIEWS.personal, component: Personal }] });
	thingPage(self, CompanyInbox, { ...look, views: [{ ...view, id: VIEWS.company, component: Company }] });
	const ideas = { title: messages.message("content"), icon: EditSquareIcon };
	const ideasView = { ...view, title: messages.message("content") };
	thingPage(self, PersonalContent, {
		...ideas,
		views: [{ ...ideasView, id: CONTENT_VIEWS.personal, component: PersonalIdeas }],
	});
	thingPage(self, CompanyContent, {
		...ideas,
		views: [{ ...ideasView, id: CONTENT_VIEWS.company, component: CompanyIdeas }],
	});
	thingPage(self, OldPage, {
		...look,
		views: [
			{
				id: needsPlugin.view("page"),
				title: messages.message("title"),
				area: "main",
				component: Moved,
				route: inboxRoute,
			},
		],
	});
	thingPage(self, DraftingKind, { title: messages.message("tickDraft"), icon: ForumIcon, views: [] });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: needsPlugin.id("open"), order: 3, component: Buttons },
	]);
	self.contribute(CodingRailRows, [
		{ kind: PersonalInbox.name, line: PersonalCount },
		{ kind: CompanyInbox.name, line: CompanyCount },
		{ kind: PersonalContent.name, line: PersonalOpen },
		{ kind: CompanyContent.name, line: CompanyOpen },
		{ kind: OldPage.name, icon: OldRowMark },
	]);
	thingPage(self, ContentKind, { title: messages.message("tickContent"), icon: EditSquareIcon, views: [] });
	entryRenderer(self, CONTENT_ENTRIES.ideas, () => <WorkNote work="ideas" />);
	entryRenderer(self, CONTENT_ENTRIES.pictures, () => <WorkNote work="pictures" />);
	entryRenderer(self, LessonsEntry, LookNote);
	entryRenderer(self, BatchEntry, ({ entry }) => <BatchNote count={entry.data.count} />);
	self.contribute(Translations, messages.translations);
});

const Personal = ({ route }: ThingViewProps<typeof PersonalInbox, typeof THERE, InboxRoute>) => (
	<Inbox route={route} side="personal" />
);
const Company = ({ route }: ThingViewProps<typeof CompanyInbox, typeof THERE, InboxRoute>) => (
	<Inbox route={route} side="company" />
);
const PersonalIdeas = ({ route }: ThingViewProps<typeof PersonalContent, typeof THERE, InboxRoute>) => (
	<Content route={route} side="personal" />
);
const CompanyIdeas = ({ route }: ThingViewProps<typeof CompanyContent, typeof THERE, InboxRoute>) => (
	<Content route={route} side="company" />
);
const PersonalOpen = () => <IdeasCount side="personal" />;
const CompanyOpen = () => <IdeasCount side="company" />;
const PersonalCount = () => <Count side="personal" />;
const CompanyCount = () => <Count side="company" />;

/** An old address of the page before. */
function Moved() {
	const { t } = useMessages(messages);
	return <Text>{t("moved")}</Text>;
}

/** What a Content chat shows of its task: his files are in it, and the ideas are on the page. */
function WorkNote({ work }: { readonly work: "ideas" | "pictures" }) {
	const { t } = useMessages(messages);
	return <Text>{t(work === "ideas" ? "ideasTask" : "picturesTask")}</Text>;
}

/** What the learning chat shows of its task: the texts are in it, and the lessons are on the page. */
function LookNote() {
	const { t } = useMessages(messages);
	return <Text>{t("looked")}</Text>;
}

/** What the drafting chat shows of a batch: its messages are on the page. */
function BatchNote({ count }: { readonly count: number }) {
	const { t, locale } = useMessages(messages);
	return <Text>{t("batch", count.toLocaleString(locale), count === 1)}</Text>;
}
