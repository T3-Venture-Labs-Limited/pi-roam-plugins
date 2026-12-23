// The Automations page: its head with the tabs, how it goes and what is next, and the tab's own content. The calendar,
// the log and the list are over every automation its reader may read, wherever it lives.

import { Button, EmptyState, Tabs } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AddThing,
	ErrorLine,
	NotAvailable,
	useLinks,
	useMessages,
	useSheet,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Callout } from "./automation-view.tsx";
import { Calendar } from "./calendar.tsx";
import { AutomationKind } from "./contract.ts";
import { type Mine, useMine, useSummary } from "./data.ts";
import { All } from "./list.tsx";
import { Log } from "./log.tsx";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import { type Place, START, TABS } from "./route.ts";
import { RunsPage } from "./run-row.tsx";
import { ImportSheet, PlaceSheet } from "./sheets.tsx";
import { atText, clockText, dateAt, daysOn } from "./words.ts";

/** Moves the page: `go` a step Back returns from, `replace` in place. */
export type Moves = Pick<ViewRoute<Place>, "go" | "replace">;

/** Under this width of its own area, in pixels, the page is narrow (`page.module.css` has the same). */
const NARROW = 720;

/** Whether the page's own area is narrow: the window may be wide, with the sidebar and a pane beside it. */
function useNarrow() {
	const page = useRef<HTMLDivElement>(null);
	const [narrow, setNarrow] = useState(false);
	useLayoutEffect(() => {
		const element = page.current!;
		const look = () => element.clientWidth > 0 && setNarrow(element.clientWidth < NARROW);
		look();
		const watch = new ResizeObserver(look);
		watch.observe(element);
		return () => watch.disconnect();
	}, []);
	return [page, narrow] as const;
}

/** The time, kept right to the half minute: the line for now moves, and midnight passes. */
export function useNow(): number {
	const [, again] = useReducer((count: number) => count + 1, 0);
	useEffect(() => {
		const timer = setInterval(again, 30_000);
		return () => clearInterval(timer);
	}, []);
	return Date.now();
}

/** The page (see the file's head). */
export function AutomationsPage({ route }: { readonly route: ViewRoute<Place> }) {
	const mine = useMine();
	if (mine.kind === "loading") return null;
	if (mine.kind === "unavailable") return <NotAvailable />;
	if (mine.kind === "failed") return <ErrorLine text={mine.error} />;
	return (
		<RunsPage mine={mine.held}>
			<Shown mine={mine.held} route={route} />
		</RunsPage>
	);
}

function Shown({ mine, route }: { readonly mine: Mine; readonly route: ViewRoute<Place> }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const links = useLinks();
	const [page, narrow] = useNarrow();
	const [living, setLiving] = useState<WorkspaceId>();
	const now = useNow();
	const { list, paused } = mine.data;
	const place = route.value;
	const none = list.length === 0;
	return (
		<div className={styles.page} data-automations-page={place.tab} data-narrow={narrow ? "" : undefined} ref={page}>
			<div className={styles.head}>
				<h1 className={styles.title}>{t("app")}</h1>
				<Tabs.Root
					className={styles.tabsRoot}
					onValueChange={(tab) => route.replace(PLACES[tab as Place["tab"]])}
					value={place.tab}
				>
					<Tabs.List aria-label={t("app")} className={styles.tabs}>
						{TABS.map((tab) => (
							<Tabs.Tab data-automations-tab={tab} key={tab} value={tab}>
								{t(TAB_NAMES[tab])}
								{tab === "all" && !none ? <span className={styles.count}>{list.length}</span> : null}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				<Health mine={mine} now={now} route={route} />
				<Button
					className={styles.new}
					data-automation-new=""
					hierarchy="primary"
					iconStart={<AddIcon />}
					onClick={() => sheet.open("place")}
				>
					{t("newAutomation")}
				</Button>
			</div>
			{paused ? <Callout semantic="warning">{t("pausedAll")}</Callout> : null}
			{none && place.tab !== "all" ? (
				<NoAutomations />
			) : place.tab === "calendar" ? (
				<Calendar mine={mine} narrow={narrow} now={now} place={place} route={route} />
			) : place.tab === "runs" ? (
				<Log filter={place.filter} mine={mine} route={route} />
			) : (
				<All mine={mine} now={now} onImport={() => sheet.open("import")} />
			)}
			{sheet.isOpen("place") ? (
				<PlaceSheet
					onClose={sheet.close}
					onPick={(picked) => {
						setLiving(picked);
						sheet.open("make");
					}}
				/>
			) : null}
			{sheet.isOpen("make") && living !== undefined ? (
				<AddThing
					onAdded={(added) => {
						sheet.close();
						if (added.kind === "thing") links.open({ kind: "thing", workspace: living, thing: added.thing });
					}}
					onClose={sheet.close}
					start={{ kind: AutomationKind.name }}
					workspace={living}
				/>
			) : null}
			{sheet.isOpen("import") ? <ImportSheet onClose={sheet.close} /> : null}
		</div>
	);
}

const PLACES = {
	calendar: START,
	runs: { tab: "runs", filter: {} },
	all: { tab: "all" },
} as const satisfies Record<Place["tab"], Place>;

const TAB_NAMES = { calendar: "tabCalendar", runs: "runs", all: "tabAll" } as const;

/** How many failed since yesterday at this time, and what runs next. */
function Health({ mine, now, route }: { readonly mine: Mine; readonly now: number; readonly route: Moves }) {
	const { t, locale } = useMessages(messages);
	const { value } = useSummary(mine, now);
	if (value === undefined) return <span className={styles.health} />;
	const { failed, next } = value;
	const name = mine.data.list.find((row) => row.automation === next?.automation)?.name;
	const language = locale ?? "en";
	const today = dateAt(now);
	const on = next === null ? "" : dateAt(next.at);
	const when =
		next === null
			? ""
			: on === today
				? clockText(next.at, language)
				: on === daysOn(today, 1)
					? t("tomorrowAt", clockText(next.at, language))
					: atText(next.at, language);
	return (
		<span className={styles.health}>
			{failed === 0 ? null : (
				<Button
					data-automations-failed={failed}
					density="compact"
					hierarchy="tertiary"
					onClick={() => route.go({ tab: "runs", filter: { outcome: "failed" } })}
					semantic="negative"
				>
					{t("failedLately", failed)}
				</Button>
			)}
			{next === null || name === undefined ? null : (
				<span className={styles.next} data-automations-next="">
					{t("nextOne", name, when)}
				</span>
			)}
		</span>
	);
}

/** What the page says while there is nothing on it. */
export function NoAutomations() {
	const { t } = useMessages(messages);
	return (
		<EmptyState.Root data-automations-none="">
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{t("emptyTitle")}</EmptyState.Title>
					<EmptyState.Description>{t("emptyText")}</EmptyState.Description>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
