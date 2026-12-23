// The changes pinned to a chat, above its message box: each with its name, how far its tasks are and which of its files
// are written, live. One alone takes two lines, several take one each and past three the rest fold away. A press opens
// the change beside the chat, the × unpins it.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { CloseIcon, KeepIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { type Archived, type Change, type Pin, Pins, Planning } from "./contract.ts";
import { PlanningPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import { Artifacts, Count, IdTag, type PinToggle, ProgressBar } from "./parts.tsx";
import { titleOf } from "./title.ts";

const PINS = ["pins", "mayPin"] as const;
const READ = ["read"] as const;

/** Changes shown before the rest fold away. */
const SHOWN = 3;

/** A chat's pins on the page: which are, and how to change them (`undefined`: the reader may not). */
export type ChatPins = {
	readonly pins: readonly Pin[];
	readonly put: ((pin: Pin) => void) | undefined;
	readonly drop: ((pin: Pin) => void) | undefined;
	readonly error: string | undefined;
};

const NONE: ChatPins = { pins: [], put: undefined, drop: undefined, error: undefined };

/** The pins of `session`; none while they load. */
export function useChatPins(session: SessionId): ChatPins {
	const hold = useHeld(Pins, { session }, PINS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (held === undefined) return NONE;
	const { pins, mayPin } = held.data;
	if (!mayPin) return { ...NONE, pins };
	return {
		pins,
		put: (pin) => void action.overlap((ctx) => held.plain.pin(pin, ctx)),
		drop: ({ machine, main, name }) => void action.overlap((ctx) => held.plain.unpin({ machine, main, name }, ctx)),
		error: action.error,
	};
}

/** Whether `a` and `b` pin the same change. */
function same(a: Pin, b: Pin): boolean {
	return a.name === b.name && a.main === b.main && a.machine === b.machine;
}

/** The pin button for `pin` in a chat; none for who may not. */
export function pinToggle({ pins, put, drop }: ChatPins, pin: Pin): PinToggle | undefined {
	if (put === undefined || drop === undefined) return undefined;
	const pinned = pins.some((each) => same(each, pin));
	return { pinned, toggle: () => (pinned ? drop(pin) : put(pin)) };
}

/** The pinned changes of `session` (see the file's head); nothing without one. */
export function PinnedChanges({
	session,
	chat,
	home,
}: {
	readonly session: SessionId;
	readonly chat: ChatPins;
	/** Where the chat works. */
	readonly home: Location | null;
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const { pins, drop } = chat;
	if (pins.length === 0) return null;
	const shown = all ? pins : pins.slice(0, SHOWN);
	const hidden = pins.length - SHOWN;
	return (
		<section aria-label={t("pinnedLabel")} className={styles.pinned} data-openspec-pinned={pins.length}>
			<ul className={styles.pins}>
				{shown.map((pin) => (
					<PinnedChange
						alone={pins.length === 1}
						home={home}
						key={`${pin.machine}\n${pin.main}\n${pin.name}`}
						onDrop={drop === undefined ? undefined : () => drop(pin)}
						pin={pin}
						session={session}
					/>
				))}
			</ul>
			{hidden <= 0 ? null : (
				<Button data-openspec-more-pins="" density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? t("fewerPins") : t("morePins", hidden)}
				</Button>
			)}
		</section>
	);
}

/** What a pinned change is now, and the folder that said so. */
type Now = { readonly from: string } & (
	| { readonly kind: "loading" | "gone" }
	| { readonly kind: "open"; readonly change: Change }
	| { readonly kind: "archived"; readonly change: Archived }
);

/** Change `pin` as its project says it is; read from the main folder once the worktree it was pinned from is gone. */
function useNow(session: SessionId, { machine, main, folder, name }: Pin): Now {
	const from = useHeld(Planning, { workspace: session, machine, folder }, READ);
	const read = from.kind === "ready" ? from.held.data.read : undefined;
	const lost = folder !== main && (read?.kind === "none" || from.kind === "failed");
	const other = useHeld(Planning, lost ? { workspace: session, machine, folder: main } : undefined, READ);
	const hold = lost ? other : from;
	const at = { from: lost ? main : folder };
	if (hold.kind === "loading") return { ...at, kind: "loading" };
	if (hold.kind !== "ready" || hold.held.data.read.kind !== "ready") return { ...at, kind: "gone" };
	const project = hold.held.data.read;
	const open = project.changes.find((change) => change.name === name);
	if (open !== undefined) return { ...at, kind: "open", change: open };
	const archived = project.archived.find((change) => change.name === name);
	return archived === undefined ? { ...at, kind: "gone" } : { ...at, kind: "archived", change: archived };
}

/** One pinned change; `alone`: on two lines, its files by their names. */
function PinnedChange({
	session,
	pin,
	home,
	alone,
	onDrop,
}: {
	readonly session: SessionId;
	readonly pin: Pin;
	readonly home: Location | null;
	readonly alone: boolean;
	readonly onDrop: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const now = useNow(session, pin);
	const { from } = now;
	const { text } = titleOf(pin.name);
	const change = now.kind === "open" || now.kind === "archived" ? now.change : undefined;
	const open = () =>
		side?.open(PlanningPane, {
			list: now.kind === "archived" ? "archived" : "active",
			item: now.kind === "archived" ? now.change.id : pin.name,
			// The project it is of, where that isn't the one this chat works in.
			...(home?.machine !== pin.machine || home.folder === from ? {} : { folder: from }),
		});
	return (
		<li
			className={styles.pin}
			data-alone={alone || undefined}
			data-openspec-pinned-change={pin.name}
			data-now={now.kind}
		>
			<button
				className={styles.pinMain}
				disabled={side === undefined || change === undefined}
				onClick={open}
				title={pin.name}
				type="button"
			>
				<span className={styles.pinName}>
					<KeepIcon />
					<IdTag name={pin.name} />
					<span className={styles.pinTitle}>{text}</span>
				</span>
				{change === undefined ? (
					<span className={styles.quiet}>{t(now.kind === "gone" ? "pinGone" : "pinLoading")}</span>
				) : (
					<>
						<span className={styles.pinProgress}>
							<ProgressBar done={change.done} total={change.total} />
							<Count done={change.done} total={change.total} />
						</span>
						<span className={styles.pinFiles}>
							{now.kind === "archived" ? (
								<span className={styles.attention} data-kind="finished">
									{t("pinArchived")}
								</span>
							) : (
								<Artifacts artifacts={change.artifacts} short={!alone} />
							)}
						</span>
					</>
				)}
			</button>
			{onDrop === undefined ? null : (
				<IconButton
					aria-label={`${t("unpin")}: ${text}`}
					data-openspec-unpin=""
					onClick={onDrop}
					title={t("unpin")}
				>
					<CloseIcon />
				</IconButton>
			)}
		</li>
	);
}
