// A Content page: the ideas on the left, the open one on the right, as an Inbox has its people. On a phone they are two
// screens.

import { Button, EmptyState, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import {
	EditSquareIcon,
	ErrorLine,
	type Held,
	SettingsIcon,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { type IdeaRow, OwnContent } from "../../content/own.ts";
import { messages } from "../../messages.ts";
import type { Side } from "../../sides.ts";
import { useOwner } from "../data.ts";
import styles from "../inbox.module.css";
import type { Route } from "../inbox.tsx";
import { step } from "../list.tsx";
import { CONTENT_TABS, type ContentTab, useContentTab } from "../typed.ts";
import { useClock, useWhen } from "../words.ts";
import { ContentSheet } from "./content-sheet.tsx";
import { CONTENT_READ, type HeldContent, useEntry } from "./data.ts";
import { type IdeaDesk, IdeaView, PostView, Top } from "./idea.tsx";

const SETTINGS = "content-settings";
const TYPEFULLY_READ = ["typefully"] as const;

/** The Content page of `side`, for the owner alone. */
export function Content({ side, route }: { readonly side: Side; readonly route: Route }) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useHeld(OwnContent, owner === undefined ? undefined : { side }, CONTENT_READ);
	if (owner === undefined || hold.kind === "unavailable")
		return <Text data-content-refused="">{t("contentNotYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	return <Page held={hold.held} route={route} side={side} />;
}

const TAB_NAMES = {
	review: "tabReview",
	drafts: "tabDrafts",
	scheduled: "tabScheduled",
	rejected: "tabRejected",
} as const;
/** What an empty tab says. */
const EMPTY = {
	review: ["emptyIdeas", "emptyIdeasHint"],
	drafts: ["emptyDrafts", "emptyDraftsHint"],
	scheduled: ["emptyScheduled", "emptyScheduledHint"],
	rejected: ["emptyRejected", "emptyRejectedHint"],
} as const;
/** How long presses are left out after the next one opened by itself. */
const SETTLE_MS = 400;
const isOpen = ({ state }: IdeaRow): boolean => state === "proposed";

function Page({ held, side, route }: { readonly held: HeldContent; readonly side: Side; readonly route: Route }) {
	const { t, locale } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [tab, setTab] = useContentTab(side);
	const [said, setSaid] = useState<{ readonly text: string; readonly undo?: () => void }>();
	const [, again] = useReducer((count: number) => count + 1, 0);
	const { rows: every, desk } = held.data;
	const rows = every.filter((row) => row.tab === tab);
	const { overlap } = useAction(held);
	const lookNow = useRef<() => void>(undefined);
	useEffect(() => {
		lookNow.current = () => void overlap((ctx) => held.plain.look({ now: false }, ctx));
	});
	useEffect(() => {
		// What he planned or threw away in Typefully shows once he is back at this page.
		const look = () => {
			if (document.visibilityState === "visible") lookNow.current?.();
		};
		look();
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	}, []);
	const kept = useRef<string>(undefined);
	/** Where the open one stood: once it moved to another tab, the one after it is next. */
	const stood = useRef(0);
	const wanted = route.value !== "" ? route.value : narrow ? undefined : kept.current;
	// An idea he decided on moves to another tab under his eyes: it shows until he picks another one.
	const shown = every.find((row) => row.id === wanted) ?? (narrow ? undefined : (rows.find(isOpen) ?? rows[0]));
	if (shown !== undefined) kept.current = shown.id;
	const at = shown === undefined ? -1 : rows.indexOf(shown);
	if (at >= 0) stood.current = at;
	const { value: entry, error } = useEntry(held, shown, at < 0 ? undefined : (rows[at + 1] ?? rows[at - 1]));
	const idea = entry?.idea ?? undefined;
	const post = entry?.post ?? undefined;

	const main = useRef<HTMLElement>(null);
	const focusNext = useRef(false);
	const turned = useRef(0);
	const here = idea?.id ?? post?.id;
	useEffect(() => {
		if (here === undefined || !focusNext.current) return;
		focusNext.current = false;
		main.current?.querySelector("h2")?.focus();
	}, [here]);

	const go = (id: string) => {
		kept.current = id;
		if (route.value === "" && narrow) route.go(id);
		else route.replace(id);
	};
	const state = useRef({ go, wanted: shown?.id, rows });
	useEffect(() => {
		state.current = { go, wanted: shown?.id, rows };
	});
	const onOpen = useCallback((id: string) => {
		setSaid(undefined);
		state.current.go(id);
	}, []);
	const ideaDesk: IdeaDesk = {
		say: (of, text, undo) => {
			const who = state.current.wanted === of ? "" : (every.find(({ id }) => id === of)?.topic ?? "");
			setSaid({ text: who === "" ? text : t("saidOf", who, text), ...(undo === undefined ? {} : { undo }) });
		},
		settling: () => performance.now() - turned.current < SETTLE_MS,
		next: (of) => {
			if (state.current.wanted !== of) return;
			const { rows: all } = state.current;
			const found = all.findIndex(({ id }) => id === of);
			const from = found < 0 ? stood.current - 1 : found;
			// The next one to decide, from here on and then from the top; with none left this one stays.
			const next = [...all.slice(from + 1), ...all.slice(0, Math.max(0, from))].find(isOpen);
			if (narrow) return route.replace("");
			if (next === undefined) return again();
			focusNext.current = true;
			turned.current = performance.now();
			state.current.go(next.id);
		},
	};
	const line =
		said === undefined ? null : (
			<output className={styles.said} data-content-said="">
				<Text>{said.text}</Text>
				{said.undo === undefined ? null : (
					<Button
						data-content-said-undo=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							setSaid(undefined);
							said.undo?.();
						}}
					>
						{t("undo")}
					</Button>
				)}
			</output>
		);
	const onBack = narrow ? () => route.replace("") : undefined;
	const detail =
		shown === undefined ? null : post !== undefined ? (
			<PostView key={post.id} onBack={onBack} post={post} row={shown} side={side} />
		) : idea !== undefined ? (
			<IdeaView desk={ideaDesk} held={held} idea={idea} key={idea.id} onBack={onBack} row={shown} side={side} />
		) : (
			<div aria-busy={error === undefined} className={styles.read}>
				<Top onBack={onBack} pillar={shown.pillar} topic={shown.topic} />
				<ErrorLine text={error} />
			</div>
		);
	return (
		<div className={styles.page} data-content={side} data-open={narrow && detail !== null ? "" : undefined}>
			<header className={`${styles.head} ${styles.many}`}>
				{narrow ? null : <h1 className={styles.title}>{t("content")}</h1>}
				<Tabs.Root
					onValueChange={(next) => {
						kept.current = undefined;
						setSaid(undefined);
						setTab(next as ContentTab);
						if (route.value !== "") route.replace("");
					}}
					value={tab}
				>
					<Tabs.List>
						{CONTENT_TABS.map((name) => {
							const count = every.filter((row) => row.tab === name).length;
							return (
								<Tabs.Tab data-content-tab={name} key={name} value={name}>
									{t(narrow && name === "review" ? "tabReviewShort" : TAB_NAMES[name])}{" "}
									{count === 0 || name === "rejected" ? null : count.toLocaleString(locale)}
								</Tabs.Tab>
							);
						})}
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				<Ask held={held} onSettings={() => sheet.open(SETTINGS)} />
			</header>
			<Work held={held} />
			{tab === "drafts" || tab === "scheduled" ? <Typefully side={side} /> : null}
			<div className={styles.two}>
				<nav aria-label={t("content")} className={styles.side}>
					{narrow && detail === null ? line : null}
					<div className={styles.lines}>
						{rows.length === 0 ? (
							<EmptyState.Root className={styles.empty} data-content-empty="">
								<EmptyState.Body>
									<EmptyState.Copy>
										<EmptyState.Title level={2}>{t(EMPTY[tab][0])}</EmptyState.Title>
										<EmptyState.Description>{t(EMPTY[tab][1])}</EmptyState.Description>
									</EmptyState.Copy>
									{tab === "review" && desk.working === "" ? (
										<EmptyState.Actions>
											<WriteNow held={held} />
										</EmptyState.Actions>
									) : null}
								</EmptyState.Body>
							</EmptyState.Root>
						) : (
							<Lines onOpen={onOpen} rows={rows} shown={shown?.id} />
						)}
					</div>
				</nav>
				<section className={styles.main} ref={main}>
					{narrow && detail === null ? null : line}
					{detail}
				</section>
			</div>
			{sheet.isOpen(SETTINGS) ? <ContentSheet onClose={sheet.close} side={side} /> : null}
		</div>
	);
}

/** The ideas, each with its day once it isn't the newest one's. */
function Lines({
	rows,
	shown,
	onOpen,
}: {
	readonly rows: readonly IdeaRow[];
	readonly shown: string | undefined;
	readonly onOpen: (id: string) => void;
}) {
	const { t, locale } = useMessages(messages);
	const when = useWhen();
	const markOf = ({ state, step: at, failed, planned }: IdeaRow): readonly [string, string?] | undefined => {
		if (failed) return [t("markFailed"), "wrong"];
		if (planned !== 0) return [when(planned)];
		if (state === "expired") return [t("markExpired")];
		switch (at) {
			case "waits":
				return [t("markWaits")];
			case "drawing":
				return [t("markDrawing")];
			case "saving":
				return [t("markSaving")];
			case "stuck":
				return [t("markStuck"), "wrong"];
			default:
				return undefined;
		}
	};
	const dayOf = (day: string | number) =>
		new Date(typeof day === "number" ? day : `${day}T12:00:00`).toLocaleDateString(locale, {
			weekday: "short",
			day: "numeric",
			month: "short",
		});
	/** What it is about and since when; one with a time says where it goes instead. */
	const about = ({ planned, pillar, x, linkedin, day, edited }: IdeaRow): string => {
		const where = [...(x ? [t("onX")] : []), ...(linkedin ? [t("onLinkedIn")] : [])];
		const since = day === "" ? (edited === 0 ? [] : [t("editedAt", dayOf(edited))]) : [dayOf(day)];
		return (planned !== 0 || pillar === "" ? [...where, ...(planned === 0 ? since : [])] : [pillar, ...since]).join(
			", ",
		);
	};
	return (
		<ul aria-label={t("content")} className={styles.list} onKeyDown={step}>
			{rows.map((row) => {
				const mark = markOf(row);
				return (
					<li key={row.id}>
						<button
							aria-current={row.id === shown ? "true" : undefined}
							className={styles.row}
							data-content-row={row.id}
							onClick={() => onOpen(row.id)}
							type="button"
						>
							<span className={styles.topic}>{row.topic}</span>
							<span className={styles.line}>
								{mark === undefined ? null : (
									<span className={styles.first} data-tone={mark[1]}>
										{mark[0]}
										{" · "}
									</span>
								)}
								{about(row)}
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/** Has ideas written now. */
function WriteNow({ held }: { readonly held: HeldContent }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	return (
		<Button
			data-content-write=""
			hierarchy="secondary"
			onClick={() => void action.run((ctx) => held.plain.write({}, ctx))}
			pending={action.pending}
		>
			{t("writeNow")}
		</Button>
	);
}

/** When ideas come next, asking for them now, and the settings. */
function Ask({ held, onSettings }: { readonly held: HeldContent; readonly onSettings: () => void }) {
	const { t } = useMessages(messages);
	const clock = useClock();
	const action = useAction(held);
	const { next, working } = held.data.desk;
	return (
		<div className={styles.end}>
			<Text className={styles.quiet} data-content-next="">
				{next === 0 ? t("noNext") : t("nextIdeas", clock(next))}
			</Text>
			<IconButton
				aria-label={t("writeNow")}
				data-content-write-now=""
				density="default"
				disabled={working !== "" || action.pending}
				hierarchy="tertiary"
				onClick={() => void action.run((ctx) => held.plain.write({}, ctx))}
				title={t("writeNow")}
			>
				<EditSquareIcon />
			</IconButton>
			<IconButton
				aria-label={t("settings")}
				data-content-settings=""
				density="default"
				hierarchy="tertiary"
				onClick={onSettings}
				title={t("settings")}
			>
				<SettingsIcon />
			</IconButton>
		</div>
	);
}

/** That Typefully couldn't be read, with what was there before. */
function Typefully({ side }: { readonly side: Side }) {
	const hold = useHeld(OwnContent, { side }, TYPEFULLY_READ);
	return hold.kind === "ready" && hold.held.data.typefully.problem !== "" ? <Unread held={hold.held} /> : null;
}

function Unread({ held }: { readonly held: Held<typeof OwnContent, typeof TYPEFULLY_READ> }) {
	const { t } = useMessages(messages);
	const clock = useClock();
	const action = useAction(held);
	const { at, problem } = held.data.typefully;
	return (
		<div className={styles.trouble}>
			<div className={styles.again} data-content-typefully="">
				<Text className={styles.bad}>
					{at === 0 ? t("typefullyNever", problem) : t("typefullyTrouble", problem, clock(at))}
				</Text>
				<Button
					data-content-look=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => held.plain.look({ now: true }, ctx))}
					pending={action.pending}
				>
					{t("tryAgain")}
				</Button>
			</div>
		</div>
	);
}

/** What happens now without him: ideas being written, the work on his decisions, or why no ideas came. */
function Work({ held }: { readonly held: HeldContent }) {
	const { t } = useMessages(messages);
	const clock = useClock();
	const action = useAction(held);
	const { working, begins, problem, learned } = held.data.desk;
	const strip = (key: string, text: string, bad: boolean, button?: { label: string; run: () => void }) => (
		<div className={styles.trouble}>
			<div className={styles.again} data-content-work={key}>
				<Text className={bad ? styles.bad : styles.quiet}>{text}</Text>
				{button === undefined ? null : (
					<Button
						data-content-work-go=""
						density="compact"
						hierarchy="tertiary"
						onClick={button.run}
						pending={action.pending}
					>
						{button.label}
					</Button>
				)}
			</div>
		</div>
	);
	if (working === "ideas") return strip("ideas", t("ideasUnderWay"), false);
	if (working === "pictures") return strip("pictures", t("workUnderWay"), false);
	if (begins !== 0)
		return strip("begins", t("begins", clock(begins)), false, {
			label: t("beginNow"),
			run: () => void action.run((ctx) => held.plain.begin({}, ctx)),
		});
	if (problem !== "")
		return strip("problem", t("ideasTrouble", problem), true, {
			label: t("tryAgain"),
			run: () => void action.run((ctx) => held.plain.write({}, ctx)),
		});
	const [rule] = learned;
	if (rule !== undefined)
		return strip("learned", t("learnedRule", rule), false, {
			label: t("forgetRule"),
			run: () => void action.run((ctx) => held.plain.forget({ rule }, ctx)),
		});
	return null;
}
