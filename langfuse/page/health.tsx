// The page Langfuse, in the shape of Pi's other pages: its name, the tabs and what is beside them on one line, the week
// under it, and the tab's own content. For the owner alone.

import { Button, ButtonLink, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	type Held,
	useAction,
	useHeld,
	useMessages,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import { OwnHealth } from "../own.ts";
import { Cards } from "./cards.tsx";
import { useLangfuse, useNumbers, useOwner } from "./data.ts";
import styles from "./page.module.css";
import { type HealthRoute, START, TABS, type Tab, WEEKS_MAX } from "./route.ts";
import { WeekPage } from "./week.tsx";
import { Wrong } from "./wrong.tsx";

const READ = ["revision", "sending", "importing", "judge"] as const;
export type HeldHealth = Held<typeof OwnHealth, typeof READ>;
export type Told = Awaited<ReturnType<HeldHealth["plain"]["week"]>>;
/** Moves the page: `go` a step Back returns from, `replace` in place. */
export type Moves = Pick<ViewRoute<HealthRoute>, "value" | "go" | "replace">;

export function Health({ route }: { readonly route: Moves }) {
	const { t } = useMessages(messages);
	const owner = useOwner() !== undefined;
	const hold = useHeld(OwnHealth, owner ? {} : undefined, READ);
	if (!owner || hold.kind === "unavailable") return <Text data-health-refused="">{t("notYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	return <Page held={hold.held} route={route} />;
}

/** The week `back`, read again with every change; the last one shows meanwhile. */
function useWeek(held: HeldHealth, back: number) {
	const { overlap } = useAction(held);
	const { plain } = held;
	const [told, setTold] = useState<{ readonly back: number; readonly week: Told }>();
	const [error, setError] = useState<string>();
	const { revision, judge } = held.data;
	const { cutoff } = judge;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or cut-off makes other numbers.
	useEffect(() => {
		let gone = false;
		void overlap((ctx) => plain.week({ back }, ctx)).then((read) => {
			if (gone) return;
			setError(read.kind === "failed" ? read.error : undefined);
			if (read.kind === "done") setTold({ back, week: read.value });
		});
		return () => {
			gone = true;
		};
	}, [plain, back, revision, cutoff, overlap]);
	return { told: told?.back === back ? told.week : undefined, error };
}

const TAB_NAMES = { week: "tabWeek", wrong: "tabWrong", mark: "tabMark" } as const satisfies Record<Tab, string>;

function Page({ held, route }: { readonly held: HeldHealth; readonly route: Moves }) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const link = useLangfuse(true);
	const { tab, back } = route.value;
	const { told, error } = useWeek(held, back);
	const { judge } = held.data;
	const counts: Partial<Record<Tab, number>> = { wrong: told?.runs.length ?? 0, mark: judge.cards };
	return (
		<div className={styles.page} data-health-page={tab}>
			<div className={styles.head}>
				<h1 className={styles.title}>{t("title")}</h1>
				<Tabs.Root
					className={styles.tabsRoot}
					onValueChange={(next) => route.replace({ ...START, tab: next as Tab, back: next === "mark" ? 0 : back })}
					value={tab}
				>
					<Tabs.List aria-label={t("title")} className={styles.tabs}>
						{TABS.map((name) => (
							<Tabs.Tab data-health-tab={name} key={name} value={name}>
								{t(TAB_NAMES[name])}
								{counts[name] ? <span className={styles.count}>{count(counts[name])}</span> : null}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				{link === undefined ? null : (
					<span className={styles.headEnd}>
						<ButtonLink data-health-langfuse="" hierarchy="tertiary" href={link} rel="noreferrer" target="_blank">
							{t("langfuse")}
						</ButtonLink>
					</span>
				)}
			</div>
			<Notices held={held} />
			{tab === "mark" ? (
				<Cards held={held} />
			) : (
				<>
					<Steps from={told?.week.from} route={route} />
					{error === undefined ? null : <ErrorLine text={error} />}
					<div className={styles.scroll}>
						{told === undefined ? null : tab === "week" ? (
							<WeekPage archived={held.data.importing.archived} judge={judge} route={route} told={told} />
						) : (
							<Wrong held={held} route={route} runs={told.runs} />
						)}
					</div>
				</>
			)}
		</div>
	);
}

/** The week that shows, and the way to others. */
function Steps({ route, from }: { readonly route: Moves; readonly from: number | undefined }) {
	const { t } = useMessages(messages);
	const { week } = useNumbers();
	const { back } = route.value;
	const go = (to: number) => route.go({ ...route.value, back: to });
	return (
		<div className={styles.tools}>
			<span className={styles.steps}>
				<IconButton
					aria-label={t("earlier")}
					data-health-earlier=""
					disabled={back >= WEEKS_MAX}
					onClick={() => go(back + 1)}
					title={t("earlier")}
				>
					<ChevronLeftIcon />
				</IconButton>
				<IconButton
					aria-label={t("later")}
					data-health-later=""
					disabled={back === 0}
					onClick={() => go(back - 1)}
					title={t("later")}
				>
					<ChevronRightIcon />
				</IconButton>
			</span>
			<h2 className={styles.period} data-health-week="">
				{from === undefined ? t("loading") : week(from)}
			</h2>
			{back === 0 ? null : (
				<Button data-health-today="" density="compact" hierarchy="tertiary" onClick={() => go(0)}>
					{t("today")}
				</Button>
			)}
		</div>
	);
}

/** What keeps the numbers from being whole. */
function Notices({ held }: { readonly held: HeldHealth }) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const { sending, importing, judge } = held.data;
	const lines = [
		...(sending.trouble === "" ? [] : [t("sendTrouble", sending.trouble, count(sending.waiting))]),
		...(sending.dropped === 0 ? [] : [t("dropped", count(sending.dropped))]),
		...(judge.trouble === "" ? [] : [t("jevTrouble", judge.trouble)]),
		...(judge.stopped ? [t("jevStopped")] : []),
		...(importing.running ? [t("importing", count(importing.left), importing.left === 1)] : []),
	];
	if (lines.length === 0) return null;
	return (
		<div className={styles.notices} data-health-notices="">
			{lines.map((line) => (
				<p key={line}>{line}</p>
			))}
		</div>
	);
}
