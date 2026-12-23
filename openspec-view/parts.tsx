// The parts every view of a change shares: its title, its files' states, its progress as a ring and as a bar, what about
// it needs a person, and the card of an open or archived change.

import { IconButton, Meter } from "@earendil-works/elanor-react";
import { CallSplitIcon, KeepIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { attentionOf } from "./actions.ts";
import type { Archived, Artifact, ArtifactState, Change } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import { titleOf } from "./title.ts";

/** An artifact's name as people read it: `proposal` is Proposal. */
export function artifactName(id: string): string {
	return id.charAt(0).toUpperCase() + id.slice(1).replaceAll("-", " ");
}

const DRAWN: Readonly<Record<ArtifactState, ReactNode>> = {
	done: (
		<>
			<circle className={styles.markFill} cx="8" cy="8" r="7" />
			<path className={styles.markSign} d="M4.8 8.3 7 10.5l4.3-4.8" />
		</>
	),
	ready: <circle className={styles.markLine} cx="8" cy="8" r="6.2" />,
	blocked: <circle className={styles.markLine} cx="8" cy="8" r="6.2" strokeDasharray="2.6 2.27" />,
	skipped: <path className={styles.markLine} d="M4 8h8" />,
	empty: (
		<>
			<circle className={styles.markFill} cx="8" cy="8" r="7" />
			<path className={styles.markSign} d="M8 4.4v4.3M8 11.3v.1" />
		</>
	),
};

/** The mark of a file's state. */
export function StateMark({ state }: { readonly state: ArtifactState }) {
	return (
		<svg aria-hidden="true" className={styles.mark} data-state={state} focusable="false" viewBox="0 0 16 16">
			{DRAWN[state]}
		</svg>
	);
}

/** A change's files, each with its state; `short`: by their first letter. */
export function Artifacts({
	artifacts,
	short = false,
}: {
	readonly artifacts: readonly Artifact[];
	readonly short?: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.artifacts} data-short={short || undefined}>
			{artifacts.map(({ id, state }) => (
				<span
					className={styles.artifact}
					data-openspec-artifact={id}
					data-state={state}
					key={id}
					title={`${artifactName(id)}: ${t(`state_${state}`)}`}
				>
					<StateMark state={state} />
					<span aria-hidden={short || undefined}>{short ? artifactName(id).charAt(0) : artifactName(id)}</span>
					<span className={styles.hidden}>{`${short ? artifactName(id) : ""} ${t(`state_${state}`)}`}</span>
				</span>
			))}
		</span>
	);
}

/** Ticked tasks of all, as a bar. */
export function ProgressBar({ done, total }: { readonly done: number; readonly total: number }) {
	const { t } = useMessages(messages);
	return (
		<Meter.Root
			aria-label={t("tasksLabel", done, total)}
			className={styles.bar}
			data-complete={(total > 0 && done === total) || undefined}
			data-openspec-progress={`${done}/${total}`}
			max={Math.max(total, 1)}
			value={done}
		>
			<Meter.Track className={styles.barTrack}>
				<Meter.Indicator className={styles.barFill} />
			</Meter.Track>
		</Meter.Root>
	);
}

/** Ticked tasks as numbers. */
export function Count({ done, total }: { readonly done: number; readonly total: number }) {
	const { t } = useMessages(messages);
	return <span className={styles.count}>{total === 0 ? t("noTasks") : t("tasks", done, total)}</span>;
}

/** Once around the ring, at its radius of 15. */
const AROUND = 2 * Math.PI * 15;

/** Ticked tasks of all, as a ring around their share: a check once all are. */
export function Ring({ done, total }: { readonly done: number; readonly total: number }) {
	const share = total === 0 ? 0 : done / total;
	const complete = total > 0 && done === total;
	return (
		<svg
			aria-hidden="true"
			className={styles.ring}
			data-complete={complete || undefined}
			data-none={total === 0 || undefined}
			focusable="false"
			viewBox="0 0 36 36"
		>
			<circle className={styles.ringTrack} cx="18" cy="18" r="15" />
			{share === 0 ? null : (
				<circle
					className={styles.ringFill}
					cx="18"
					cy="18"
					r="15"
					strokeDasharray={`${share * AROUND} ${AROUND}`}
					transform="rotate(-90 18 18)"
				/>
			)}
			{complete ? (
				<path className={styles.ringCheck} d="M12 18.5l4.2 4.2 8-9" />
			) : (
				<text className={styles.ringText} dominantBaseline="central" textAnchor="middle" x="18" y="18.5">
					{total === 0 ? "–" : Math.floor(share * 100)}
				</text>
			)}
		</svg>
	);
}

/** A change's issue number, as a tag; none where its name has none. */
export function IdTag({ name }: { readonly name: string }) {
	const { id } = titleOf(name);
	return id === "" ? null : <span className={styles.idTag}>{id}</span>;
}

/** What about `change` needs a person, in words; nothing when nothing does. */
export function AttentionLine({ change }: { readonly change: Pick<Change, "artifacts" | "done" | "total"> }) {
	const { t } = useMessages(messages);
	const attention = attentionOf(change);
	if (attention === undefined) return null;
	const files = attention.kind === "finished" ? "" : attention.files.map(artifactName).join(", ");
	return (
		<span className={styles.attention} data-kind={attention.kind} data-openspec-attention={attention.kind}>
			{attention.kind === "finished"
				? t("finished")
				: attention.kind === "missing"
					? t("missing", files)
					: t("emptyFiles", files)}
		</span>
	);
}

/** Which worktree a change's numbers come from; nothing for the main folder. */
export function WorktreeLine({ change }: { readonly change: Change }) {
	const { t } = useMessages(messages);
	if (change.worktree === "") return null;
	return (
		<span className={styles.worktree} title={t("inWorktree", change.worktree)}>
			<CallSplitIcon />
			<span>{change.own ? t("thisWorktree") : change.worktree}</span>
		</span>
	);
}

/** Pins a change to the chat, or unpins it. */
export type PinToggle = { readonly pinned: boolean; readonly toggle: () => void };

/** The card's pin. */
function PinButton({ name, pin }: { readonly name: string; readonly pin: PinToggle }) {
	const { t } = useMessages(messages);
	const label = t(pin.pinned ? "unpin" : "pin");
	return (
		<IconButton
			aria-label={`${label}: ${titleOf(name).text}`}
			aria-pressed={pin.pinned}
			className={styles.cardPin}
			data-openspec-pin={name}
			onClick={pin.toggle}
			title={label}
		>
			<KeepIcon />
		</IconButton>
	);
}

/** A card: a press anywhere on it opens what it shows, but for its pin. */
function Card({
	name,
	done,
	total,
	children,
	onOpen,
	data,
	pin,
}: {
	readonly name: string;
	readonly done: number;
	readonly total: number;
	readonly children: ReactNode;
	readonly onOpen: () => void;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly pin?: PinToggle | undefined;
}) {
	return (
		<li className={styles.card} data-pinned={pin?.pinned || undefined} data-with-pin={pin !== undefined || undefined}>
			<button className={styles.cardMain} onClick={onOpen} title={name} type="button" {...data}>
				<Ring done={done} total={total} />
				<span className={styles.cardBody}>
					<span className={styles.cardTop}>
						<IdTag name={name} />
						<Count done={done} total={total} />
					</span>
					<span className={styles.cardTitle}>{titleOf(name).text}</span>
					{children}
				</span>
			</button>
			{pin === undefined ? null : <PinButton name={name} pin={pin} />}
		</li>
	);
}

/** An open change as a card. */
export function ChangeCard({
	change,
	onOpen,
	pin,
}: {
	readonly change: Change;
	readonly onOpen: () => void;
	readonly pin?: PinToggle | undefined;
}) {
	return (
		<Card
			data={{ "data-openspec-change": change.name }}
			done={change.done}
			name={change.name}
			onOpen={onOpen}
			pin={pin}
			total={change.total}
		>
			<Artifacts artifacts={change.artifacts} />
			<span className={styles.cardFoot}>
				<WorktreeLine change={change} />
				<AttentionLine change={change} />
			</span>
		</Card>
	);
}

/** An archived change as a card: its files only where one is missing, and what was left unticked. */
export function ArchivedCard({ change, onOpen }: { readonly change: Archived; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const left = change.total - change.done;
	return (
		<Card
			data={{ "data-openspec-archived": change.id }}
			done={change.done}
			name={change.name}
			onOpen={onOpen}
			total={change.total}
		>
			{change.artifacts.some(({ state }) => state !== "done") ? <Artifacts artifacts={change.artifacts} /> : null}
			<span className={styles.cardFoot}>
				{change.date === "" ? null : <span className={styles.quiet}>{change.date}</span>}
				{left > 0 ? (
					<span className={styles.attention} data-openspec-unticked={left}>
						{t("unticked", left)}
					</span>
				) : null}
			</span>
		</Card>
	);
}
