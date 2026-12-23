// An Inbox: who waits on the left, the open conversation on the right. On a phone they are two screens, and Back returns
// to the list. The page holds light lists; a conversation is read when it opens.

import { Button, EmptyState, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RefreshIcon,
	SettingsIcon,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Checks, OwnInbox, type Row } from "../own.ts";
import type { Channel, Side } from "../sides.ts";
import { Conversation, type Desk, Opening } from "./conversation.tsx";
import { type HeldInbox, INBOX_READ, useOwner, useTalk } from "./data.ts";
import styles from "./inbox.module.css";
import { Filters, Folded, List, passes } from "./list.tsx";
import type { Said } from "./notice.ts";
import type { InboxRoute } from "./route.ts";
import { SettingsSheet } from "./settings-sheet.tsx";
import { type Tab, useFilter, useTab, useTyped, useUnfolded } from "./typed.ts";
import { useChannelName, useClock, usePlaceName } from "./words.ts";

const SETTINGS = "settings";

/** The address of the open conversation, as the page host gives it. */
export type Route = {
	readonly value: InboxRoute;
	go(value: InboxRoute): void;
	replace(value: InboxRoute): void;
};

/** Inbox `side`, for the owner alone. */
export function Inbox({ side, route }: { readonly side: Side; readonly route: Route }) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useHeld(OwnInbox, owner === undefined ? undefined : { side }, INBOX_READ);
	if (owner === undefined || hold.kind === "unavailable") return <Text data-inbox-refused="">{t("notYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	return <Page held={hold.held} route={route} side={side} />;
}

type OtherList = "todo" | "skipped" | "unsorted" | "drafts";

/** A list that is only sent while something shows it; `undefined`: not here yet. */
function useOther(side: Side, name: OtherList, on: boolean): readonly Row[] | undefined {
	const hold = useHeld(OwnInbox, on ? { side } : undefined, [name]);
	return hold.kind === "ready" ? hold.held.data[name] : undefined;
}

const NONE: readonly Row[] = [];

/** How long presses are left out after the next one opened by itself. */
const SETTLE_MS = 400;

function Page({ held, side, route }: { readonly held: HeldInbox; readonly side: Side; readonly route: Route }) {
	const { t, locale } = useMessages(messages);
	const channelName = useChannelName();
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [tab, setTab] = useTab(side);
	const [filter, setFilter] = useFilter(side);
	const [unfolded, setUnfolded] = useUnfolded(side);
	const [said, setSaid] = useState<Said>();
	const [, again] = useReducer((count: number) => count + 1, 0);
	const { counts, checks } = held.data;
	const folds = (name: "unsorted" | "drafts") => tab === "reply" && counts[name] > 0 && unfolded.includes(name);
	const todo = useOther(side, "todo", tab === "todo");
	const skipped = useOther(side, "skipped", tab === "skipped");
	// Light lists as well: both are here with their tab, so the filter's numbers are right.
	const unsorted = useOther(side, "unsorted", tab === "reply" && counts.unsorted > 0)?.filter((row) =>
		passes(filter, row),
	);
	const drafts = useOther(side, "drafts", tab === "reply" && counts.drafts > 0)?.filter((row) => passes(filter, row));
	const whole = { reply: held.data.reply, todo, skipped }[tab];
	const rows = (whole ?? NONE).filter((row) => passes(filter, row));
	const below = [...(folds("unsorted") ? (unsorted ?? NONE) : NONE), ...(folds("drafts") ? (drafts ?? NONE) : NONE)];

	/** Where the open one stood: when he is done with it, the one that takes its place opens. */
	const stood = useRef(0);
	/** The open one: it stays while it is there, whatever comes in above it, so a press never meets another. */
	const kept = useRef<string>(undefined);
	/** The one he just dealt with: it may show a moment longer, and isn't opened again by itself. */
	const left = useRef<string>(undefined);
	/** The line of the open one as it last was, and the conversations a press is under way for. */
	const last = useRef<Row>(undefined);
	const acting = useRef(new Set<string>());
	const find = (talk: string | undefined) =>
		talk === undefined
			? undefined
			: (rows.find((row) => row.talk === talk) ??
				below.find((row) => row.talk === talk) ??
				// It left its list before the press that took it out ended.
				(last.current?.talk === talk && acting.current.has(talk) ? last.current : undefined));
	// On a phone the address alone says it: without one the list shows.
	const wanted = route.value !== "" ? route.value : narrow ? undefined : kept.current;
	const ready = whole !== undefined && (!folds("unsorted") || unsorted) && (!folds("drafts") || drafts);
	const missing = Boolean(ready) && wanted !== undefined && find(wanted) === undefined;
	/** An address of a conversation that is in no list. */
	const [lost, setLost] = useState<string>();
	/** It left by itself (answered on his phone): said, and nothing takes its place under his finger. */
	const gone = missing && (last.current?.talk === wanted || lost === wanted);
	const rest = rows.filter(({ talk }) => talk !== left.current);
	const shown = missing
		? undefined
		: (find(wanted) ?? (narrow ? undefined : rest[Math.min(stood.current, rest.length - 1)]));
	const at = shown === undefined ? -1 : rows.indexOf(shown);
	if (at >= 0) stood.current = at;
	if (!missing && ready) kept.current = shown?.talk;
	if (shown !== undefined) last.current = shown;
	const { value: talk, error } = useTalk(held, shown, at < 0 ? undefined : (rows[at + 1] ?? rows[at - 1]));

	/** An address opened before its list: which one it is in, is asked. */
	const { overlap } = useAction(held);
	const seek = missing && !gone ? wanted : undefined;
	useEffect(() => {
		if (seek === undefined) return;
		void overlap((ctx) => held.plain.read({ talk: seek }, ctx)).then((read) => {
			const group = read.kind === "done" ? read.value?.talk.group : undefined;
			if (group === undefined) return setLost(seek);
			setFilter({ channel: "", box: "" });
			setTab(group === "task" ? "todo" : group === "skipped" ? "skipped" : "reply");
			if (group === "unsorted") setUnfolded((all) => [...all, "unsorted"]);
			if (group === "draft") setUnfolded((all) => [...all, "drafts"]);
		});
	}, [seek, held, overlap, setFilter, setTab, setUnfolded]);

	/** After a press the next one takes the focus: he goes on without the mouse. */
	const main = useRef<HTMLElement>(null);
	const focusNext = useRef(false);
	/** He opened it with the keyboard: he goes on in the reply box, not through all other lines. */
	const byKey = useRef(false);
	/** When the next one last opened by itself. */
	const turned = useRef(0);
	const here = talk?.talk;
	useEffect(() => {
		if (here === undefined || !focusNext.current) return;
		focusNext.current = false;
		const reply = byKey.current ? main.current?.querySelector<HTMLElement>("[data-inbox-reply]") : undefined;
		byKey.current = false;
		(reply ?? main.current?.querySelector("h2"))?.focus();
	}, [here]);

	const open = (next: string) => {
		setSaid(undefined);
		left.current = undefined;
		kept.current = next;
		if (route.value === "" && narrow) route.go(next);
		else route.replace(next);
	};
	/** Lets go of the open one: on a wide page the next one opens, on a phone the list. */
	const letGo = () => {
		left.current = wanted;
		kept.current = undefined;
		focusNext.current = !narrow;
		turned.current = performance.now();
		if (route.value === "") again();
		else route.replace("");
	};
	const now = useRef({ open, letGo, wanted });
	useEffect(() => {
		now.current = { open, letGo, wanted };
	});
	const onOpen = useCallback((next: string, keyboard: boolean) => {
		if (keyboard) {
			byKey.current = true;
			focusNext.current = true;
		}
		now.current.open(next);
	}, []);
	/** One he took back: it opens once its line is here again. */
	const [returning, setReturning] = useState<string>();
	const back = returning !== undefined && rows.some((row) => row.talk === returning) ? returning : undefined;
	useEffect(() => {
		if (back === undefined) return;
		setReturning(undefined);
		focusNext.current = !narrow;
		now.current.open(back);
	}, [back, narrow]);
	const names = useRef(new Map<string, string>());
	const desk: Desk = {
		begin: (id) => {
			acting.current.add(id);
			names.current.set(id, last.current?.who ?? "");
			setSaid(undefined);
		},
		say: (next) => {
			if (next.of === now.current.wanted) return setSaid(next);
			// He is at another one by now: it is said with the name, and only a failure takes the place of a line with Undo.
			const line = { ...next, text: t("saidOf", names.current.get(next.of) ?? "", next.text) };
			setSaid((shows) => (shows?.undo !== undefined && !next.failed ? shows : line));
		},
		done: (id, stays) => {
			acting.current.delete(id);
			if (now.current.wanted === id && !stays) now.current.letGo();
			else again();
		},
		reopen: setReturning,
		settling: () => performance.now() - turned.current < SETTLE_MS,
	};
	/** Another list: it starts at its top. */
	const turn = (change: () => void) => {
		setSaid(undefined);
		stood.current = 0;
		left.current = undefined;
		kept.current = undefined;
		change();
		if (route.value !== "") route.replace("");
	};

	const [lostWords] = useTyped(wanted ?? "");
	const line =
		said === undefined ? null : (
			<output className={styles.said} data-inbox-said="">
				<Text>{said.text}</Text>
				{said.undo === undefined ? null : (
					<Button
						data-inbox-undo=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							said.undo?.();
							setSaid(undefined);
						}}
					>
						{said.label ?? t("undo")}
					</Button>
				)}
			</output>
		);
	const onBack = narrow ? () => route.replace("") : undefined;
	const detail = gone ? (
		<div className={styles.gone} data-inbox-gone="">
			<Text>{t("handled")}</Text>
			{lostWords === null || lostWords.text.trim() === "" ? null : (
				<>
					<Text className={styles.quiet}>{t("youTyped")}</Text>
					<div className={styles.words} data-inbox-lost-words="" dir="auto">
						{lostWords.text}
					</div>
				</>
			)}
			<Button hierarchy="secondary" onClick={letGo}>
				{t("goOn")}
			</Button>
		</div>
	) : shown === undefined ? null : talk === undefined ? (
		<Opening error={error} onBack={onBack} row={shown} />
	) : (
		<Conversation desk={desk} held={held} key={shown.talk} onBack={onBack} talk={talk} />
	);
	const fold = (name: "unsorted" | "drafts", title: "groupUnsorted" | "groupDrafts", lines: readonly Row[]) =>
		tab !== "reply" || lines.length === 0 ? null : (
			<Folded
				name={name}
				onOpenChange={(on) => {
					setUnfolded((all) => (on ? [...all, name] : all.filter((each) => each !== name)));
					// The open one goes with its list.
					if (!on && lines.some((row) => row.talk === wanted)) {
						kept.current = undefined;
						if (route.value !== "") route.replace("");
					}
				}}
				open={unfolded.includes(name)}
				title={t(title, lines.length.toLocaleString(locale))}
			>
				<List
					label={t(title, lines.length.toLocaleString(locale))}
					onOpen={onOpen}
					rows={lines}
					shown={shown?.talk}
				/>
			</Folded>
		);
	/** A place that was looked at and is on is always among these. */
	const off = checks.last !== 0 && checks.places.length === 0;
	const troubled = checks.places.some(({ kind }) => kind !== "ok" && kind !== "skipped");
	return (
		<div className={styles.page} data-inbox={side} data-open={narrow && detail !== null ? "" : undefined}>
			<header className={styles.head}>
				{narrow ? null : <h1 className={styles.title}>{t("title")}</h1>}
				<Tabs.Root onValueChange={(next) => turn(() => setTab(next as Tab))} value={tab}>
					<Tabs.List>
						<Tabs.Tab data-inbox-tab="reply" value="reply">
							{t("tabReply")} {counts.reply === 0 ? null : counts.reply.toLocaleString(locale)}
						</Tabs.Tab>
						<Tabs.Tab data-inbox-tab="todo" value="todo">
							{t("tabTodo")} {counts.todo === 0 ? null : counts.todo.toLocaleString(locale)}
						</Tabs.Tab>
						<Tabs.Tab data-inbox-tab="skipped" value="skipped">
							{t("tabSkipped")}
						</Tabs.Tab>
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				<CheckNow checks={checks} held={held} narrow={narrow} onSettings={() => sheet.open(SETTINGS)} />
			</header>
			<Trouble checks={checks} held={held} />
			<div className={styles.two}>
				<nav aria-label={t("title")} className={styles.side}>
					<Filters
						filter={filter}
						onChange={(next) => turn(() => setFilter(next))}
						rows={whole ?? NONE}
						side={side}
					/>
					{narrow && detail === null ? line : null}
					<div className={styles.lines}>
						{whole === undefined ? null : rows.length > 0 ? (
							<List
								label={t({ reply: "tabReply", todo: "tabTodo", skipped: "tabSkipped" }[tab] as "tabReply")}
								onOpen={onOpen}
								rows={rows}
								shown={shown?.talk}
							/>
						) : filter.channel !== "" && whole.length > 0 ? (
							<Nothing
								action={
									<Button
										data-inbox-show-all=""
										hierarchy="secondary"
										onClick={() => turn(() => setFilter({ channel: "", box: "" }))}
									>
										{t("showAll")}
									</Button>
								}
								title={t(
									"channelDone",
									filter.box === "" ? channelName(filter.channel as Channel) : filter.box,
								)}
							/>
						) : (
							<Nothing {...EMPTY[tab](t, off ? "emptyOff" : troubled ? "emptyKnown" : "emptyReplyHint")} />
						)}
						{fold("unsorted", "groupUnsorted", unsorted ?? NONE)}
						{fold("drafts", "groupDrafts", drafts ?? NONE)}
					</div>
				</nav>
				<section className={styles.main} ref={main}>
					{narrow && detail === null ? null : line}
					{detail}
				</section>
			</div>
			{sheet.isOpen(SETTINGS) ? <SettingsSheet onClose={sheet.close} side={side} /> : null}
		</div>
	);
}

type T = ReturnType<typeof messages.in>;

/** What an empty list says. */
const EMPTY: Readonly<
	Record<Tab, (t: T, hint: "emptyOff" | "emptyKnown" | "emptyReplyHint") => { title: string; hint: string }>
> = {
	reply: (t, hint) => ({ title: t("emptyReply"), hint: t(hint) }),
	todo: (t) => ({ title: t("emptyTodo"), hint: t("emptyTodoHint") }),
	skipped: (t) => ({ title: t("emptySkipped"), hint: t("emptySkippedHint") }),
};

function Nothing({
	title,
	hint,
	action,
}: {
	readonly title: string;
	readonly hint?: string;
	readonly action?: ReactNode;
}) {
	return (
		<EmptyState.Root className={styles.empty} data-inbox-empty="">
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{title}</EmptyState.Title>
					{hint === undefined ? null : <EmptyState.Description>{hint}</EmptyState.Description>}
				</EmptyState.Copy>
				{action === undefined ? null : <EmptyState.Actions>{action}</EmptyState.Actions>}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** When it looked, Check now and the settings. */
function CheckNow({
	held,
	checks,
	narrow,
	onSettings,
}: {
	readonly held: HeldInbox;
	readonly checks: Checks;
	readonly narrow: boolean;
	readonly onSettings: () => void;
}) {
	const { t } = useMessages(messages);
	const clock = useClock();
	const action = useAction(held);
	const checking = checks.checking || action.pending;
	const last = checking ? t("checking") : checks.last === 0 ? t("never") : t("last", clock(checks.last));
	return (
		<div className={styles.end}>
			{narrow && !checking ? null : (
				<Text
					className={styles.quiet}
					data-inbox-last=""
					title={checks.next === 0 ? undefined : t("next", clock(checks.next))}
				>
					{last}
				</Text>
			)}
			<IconButton
				aria-label={t("checkNow")}
				data-inbox-check=""
				density="default"
				disabled={checking}
				hierarchy="tertiary"
				onClick={() => void action.run((ctx) => held.plain.check({}, ctx))}
				title={t("checkNow")}
			>
				<RefreshIcon />
			</IconButton>
			<IconButton
				aria-label={t("settings")}
				data-inbox-settings=""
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

/** Every place that couldn't be looked at, and why no suggestions come: never an empty list that says nothing. */
function Trouble({ checks, held }: { readonly checks: Checks; readonly held: HeldInbox }) {
	const { t, locale } = useMessages(messages);
	const placeName = usePlaceName();
	const clock = useClock();
	const action = useAction(held);
	const lines: ReactNode[] = [];
	const said = (key: string, text: string, since = 0) =>
		lines.push(
			<Text className={since === 0 ? styles.quiet : styles.bad} data-inbox-trouble={key} key={key}>
				{text}
				{since === 0 ? "" : ` (${t("since", clock(since))})`}
			</Text>,
		);
	const closed = checks.places.filter(({ kind }) => kind === "closed");
	if (closed.length > 0) {
		const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(
			closed.map(({ place }) => placeName(place)),
		);
		said("beeper", t("beeperClosed", names), Math.min(...closed.map(({ since }) => since)));
	}
	for (const { place, kind, why, since, left } of checks.places) {
		if (kind === "sign-in") said(place, t("placeSignIn", placeName(place), why), since);
		if (kind === "failed") said(place, t("placeTrouble", placeName(place), why), since);
		if (left > 0)
			said(`${place}-left`, t("leftAt", place.includes("@") ? place : "Beeper", left.toLocaleString(locale)));
	}
	const { problem, model } = checks.drafts;
	if (problem !== "")
		lines.push(
			<div className={styles.again} key="drafts">
				<Text className={styles.bad} data-inbox-trouble="drafts">
					{t("draftsTrouble", problem, problem.includes(model) ? "" : model)}
				</Text>
				<Button
					data-inbox-draft-again=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => held.plain.draftAgain({}, ctx))}
					pending={action.pending}
				>
					{t("tryAgain")}
				</Button>
			</div>,
		);
	return lines.length === 0 ? null : <div className={styles.trouble}>{lines}</div>;
}
