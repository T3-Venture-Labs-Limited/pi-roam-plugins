// OpenSpec in a session: the view beside its chat, and with its message box the changes pinned to the chat (above the
// box, `pinned.tsx`), the progress button in the window's bar and what puts a pressed button's request into the box.

import { Button, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import {
	ArrowBackIcon,
	ErrorLine,
	NotAvailable,
	TaskAltIcon,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type SidePartProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isRequest, requestFor, requestForNew } from "./actions.ts";
import { type Change, type Pin, Planning, type Project } from "./contract.ts";
import { PlanningPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import { leave, onLeft, take } from "./pending.ts";
import { PinnedChanges, pinToggle, useChatPins } from "./pinned.tsx";
import { ProjectView } from "./project-view.tsx";
import { type PaneSpot, type SpotValue, START } from "./spot.ts";

const READ = ["read"] as const;

/** The view beside the chat: the OpenSpec of the folder the conversation works in, or of the one its route names. */
export function PlanningPaneView({ session, conversation, route }: SidePartProps<PaneSpot | undefined>) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	const narrow = useNarrowViewport();
	switch (where.kind) {
		case "loading":
			return <Text className={styles.quiet}>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={where.error} />;
		case "ready": {
			if (where.chosen === null) return <Text className={styles.quiet}>{t("nowhere")}</Text>;
			const other = route.value?.folder === where.chosen.folder ? undefined : route.value?.folder;
			const at = other === undefined ? where.chosen : { ...where.chosen, folder: other as Location["folder"] };
			return (
				<div className={styles.pane} data-narrow={narrow || undefined} data-openspec-pane="">
					{other === undefined ? null : (
						<Button
							className={styles.home}
							density="compact"
							hierarchy="tertiary"
							iconStart={<ArrowBackIcon />}
							onClick={() => route.go(undefined)}
						>
							{t("ownProject")}
						</Button>
					)}
					<AtFolder
						at={at}
						go={(spot) => route.go(other === undefined ? spot : { ...(spot ?? START), folder: other })}
						key={`${session}\n${at.machine}\n${at.folder}`}
						session={session}
						spot={route.value}
					/>
				</div>
			);
		}
	}
}

function AtFolder({
	session,
	at,
	spot,
	go,
}: {
	readonly session: SessionId;
	readonly at: Location;
	readonly spot: SpotValue | undefined;
	readonly go: (spot: SpotValue | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(Planning, { workspace: session, machine: at.machine, folder: at.folder }, READ);
	const side = useSessionSide();
	const tabs = useSessionTabs();
	const narrow = useNarrowViewport();
	const chat = useChatPins(session);
	if (hold.kind === "loading") return <Text className={styles.quiet}>{t("loading")}</Text>;
	if (hold.kind === "unavailable") return hold.why === undefined ? <NotAvailable /> : <ErrorLine text={hold.why} />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const { read } = hold.held.data;
	const ask = async (request: (project: Project) => string) => {
		if (read.kind !== "ready") return;
		leave(session, { text: request(read) });
		// A phone shows one view at a time: the message box is in the chat's.
		const chat = tabs?.views.find((view) => view.kind === "transcript");
		if (narrow && chat !== undefined) tabs?.show(chat.pane);
	};
	const pinOf = (change: Change) =>
		read.kind === "ready"
			? pinToggle(chat, { machine: at.machine, main: read.main, folder: at.folder, name: change.name })
			: undefined;
	return (
		<>
			<ErrorLine text={chat.error} />
			{read.kind === "ready" && !read.live ? (
				<ReadAtTurnEnds refresh={hold.held.plain.refresh} session={session} />
			) : null}
			<ProjectView
				folder={at.folder}
				go={go}
				methods={hold.held.plain}
				onAction={(action, change) => ask((project) => requestFor(action, change, project))}
				onNew={() => ask(({ commands }) => requestForNew(commands))}
				pinOf={pinOf}
				read={read}
				spot={spot}
				{...(side === undefined
					? {}
					: { onFile: (path: string) => side.open(FilePane, { machine: at.machine, path }, { pending: true }) })}
			/>
		</>
	);
}

const CONVERSATIONS = ["conversations"] as const;

/**
 * Calls `refresh` whenever the session's agents stop working: what isn't followed live is read again then. A part of its
 * own, only there where it is needed: it draws again at every step of a working agent, and the view around it must not.
 */
function ReadAtTurnEnds({
	session,
	refresh,
}: {
	readonly session: SessionId;
	readonly refresh: (ctx: Context) => Promise<unknown>;
}) {
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy = rows?.some((row) => row.run.kind === "busy") === true;
	const was = useRef(false);
	const action = useAction();
	const read = useEffectEvent(() => void action.overlap((ctx) => refresh(ctx)));
	useEffect(() => {
		if (was.current && !busy) read();
		was.current = busy;
	}, [busy]);
	return null;
}

/** With a session's message box: what is left for it, the pinned changes and the progress button (see the file's head). */
export function WithComposer({ where, insert, focus }: ComposerButtonProps) {
	const { session, conversation } = where;
	const here = useRef<HTMLSpanElement>(null);
	// The request last put in: another one takes its place while nobody typed into it (also one kept over a reload).
	const last = useRef("");
	const [toPin, setToPin] = useState<Pin>();
	const taken = useEffectEvent(() => {
		const left = session === undefined ? undefined : take(session);
		if (left === undefined) return;
		const { text, pin } = left;
		if (pin !== undefined) setToPin(pin);
		const box = nearest(here.current, "[data-message]");
		const now = box?.innerText.trim() ?? "";
		// Somebody's own words stay, the request on lines after them.
		const after = now !== "" && now !== last.current && !isRequest(now);
		if (box !== undefined && now !== "") {
			const selection = getSelection();
			box.focus();
			selection?.selectAllChildren(box);
			if (after) selection?.collapseToEnd();
		}
		last.current = text.trim();
		// The box learns of a selection made here a moment later.
		setTimeout(() => {
			insert(after ? `\n\n${text}` : text);
			focus();
		}, 50);
	});
	useEffect(() => {
		// The box's own editor is ready a moment after its parts are.
		const later = setTimeout(taken, 0);
		const stop = onLeft(() => taken());
		return () => {
			clearTimeout(later);
			stop();
		};
	}, []);
	if (session === undefined) return null;
	return (
		<>
			<span hidden ref={here} />
			<InSession
				conversation={conversation}
				here={here}
				onPinned={() => setToPin(undefined)}
				session={session}
				toPin={toPin}
			/>
		</>
	);
}

/** The pinned changes above the message box and the progress button; `toPin` is pinned once the chat's pins are known. */
function InSession({
	session,
	conversation,
	here,
	toPin,
	onPinned,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly here: RefObject<HTMLElement | null>;
	readonly toPin: Pin | undefined;
	readonly onPinned: () => void;
}) {
	const where = useConversationLocation(session, conversation);
	const at = where.kind === "ready" ? where.chosen : null;
	const chat = useChatPins(session);
	const { put } = chat;
	const ready = put !== undefined;
	const pinIt = useEffectEvent(() => {
		if (toPin === undefined || put === undefined) return;
		put(toPin);
		onPinned();
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: pinned once both are there.
	useEffect(() => pinIt(), [toPin, ready]);
	return (
		<>
			<AboveBox here={here}>
				<PinnedChanges chat={chat} home={at} session={session} />
			</AboveBox>
			{at === null ? null : <ButtonAt at={at} pinned={chat.pins.length > 0} session={session} />}
		</>
	);
}

/**
 * Draws `children` right above the message box `here` is with: Pi Roam has no slot there, so in an element of its own put
 * before the box. Where the box isn't found, they show where they are.
 */
function AboveBox({ here, children }: { readonly here: RefObject<HTMLElement | null>; readonly children: ReactNode }) {
	const [place, setPlace] = useState<HTMLElement | null>();
	useLayoutEffect(() => {
		const box = nearest(here.current, "[data-composer]");
		if (box === undefined) return setPlace(null);
		const made = document.createElement("div");
		made.className = styles.above ?? "";
		box.before(made);
		setPlace(made);
		return () => made.remove();
	}, [here]);
	if (place === undefined) return null;
	return place === null ? children : createPortal(children, place);
}

/** What matches `selector` closest around `inside`: in the smallest element around it that holds one. */
function nearest(inside: HTMLElement | null, selector: string): HTMLElement | undefined {
	for (let at = inside; at !== null; at = at.parentElement) {
		const found = at.querySelector<HTMLElement>(selector);
		if (found !== null) return found;
	}
	return undefined;
}

/**
 * The window bar's button for the project at `at`: its worktree's own change's progress, or how many are open; only how
 * many while changes are `pinned` above the message box, which show their progress there.
 */
function ButtonAt({
	session,
	at,
	pinned,
}: {
	readonly session: SessionId;
	readonly at: Location;
	readonly pinned: boolean;
}) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useHeld(Planning, { workspace: session, machine: at.machine, folder: at.folder }, READ);
	const read = hold.kind === "ready" ? hold.held.data.read : undefined;
	if (side === undefined || read?.kind !== "ready" || read.changes.length === 0) return null;
	const own = read.changes.filter((change) => change.own);
	const [one] = own.length === 1 ? own : read.changes;
	const single = pinned ? undefined : own.length === 1 || read.changes.length === 1 ? one : undefined;
	const what =
		single !== undefined && single.total > 0
			? t("buttonOne", single.done, single.total)
			: t("buttonMany", read.changes.length);
	const spot: PaneSpot = single === undefined ? START : { list: "active", item: single.name };
	return (
		<TitleBarItem id="superdao.openspec.progress">
			<Button
				aria-label={t("buttonLabel", single === undefined ? what : `${single.name}, ${what}`)}
				data-openspec-button={what}
				density="compact"
				hierarchy="tertiary"
				iconStart={<TaskAltIcon />}
				onClick={() => side.open(PlanningPane, spot)}
				title={single?.name ?? t("title")}
			>
				{what}
			</Button>
		</TitleBarItem>
	);
}
