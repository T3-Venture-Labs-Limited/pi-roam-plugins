// The lists: who waits, a line for each. A line is drawn again only when it changed, and only those on screen are laid
// out, so hundreds of them scroll freely.

import { Chip, Collapsible } from "@earendil-works/elanor-react";
import { ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, memo, type ReactNode } from "react";
import { messages } from "../messages.ts";
import type { Row } from "../own.ts";
import { MAILBOXES } from "../places/types.ts";
import { type Channel, channelOf, channelsOf, type Side } from "../sides.ts";
import styles from "./inbox.module.css";
import type { Filter } from "./typed.ts";
import { useChannelName, useSince } from "./words.ts";

/** Whether `row` is among what he filters by. */
export const passes = ({ channel, box }: Filter, { place }: Row): boolean =>
	(channel === "" || channelOf(place) === channel) && (channel !== "email" || box === "" || place === box);

/** Up and Down go through the lines, wherever the list is long. */
export function step(event: KeyboardEvent<HTMLUListElement>) {
	if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
	const lines = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
	const at = lines.indexOf(event.target as HTMLButtonElement);
	const next = lines[at + (event.key === "ArrowDown" ? 1 : -1)];
	if (at < 0 || next === undefined) return;
	event.preventDefault();
	next.focus();
}

/** The lines of `rows`. */
export function List({
	rows,
	shown,
	label,
	onOpen,
}: {
	readonly rows: readonly Row[];
	/** The open conversation. */
	readonly shown: string | undefined;
	readonly label: string;
	/** The same function while the page lives: a new one would draw every line again. */
	readonly onOpen: (talk: string, byKey: boolean) => void;
}) {
	const since = useSince();
	const channelName = useChannelName();
	return (
		<ul aria-label={label} className={styles.list} onKeyDown={step}>
			{rows.map((row) => (
				<Line
					current={row.talk === shown}
					first={rows.every(({ talk }) => talk !== shown) && row === rows[0]}
					key={row.talk}
					onOpen={onOpen}
					row={row}
					where={`${channelName(channelOf(row.place))}, ${since(row.at)}`}
				/>
			))}
		</ul>
	);
}

/** Two copies of a line that show the same: each change of a list makes new rows of all of them. */
const same = (a: LineProps, b: LineProps): boolean =>
	a.current === b.current &&
	a.first === b.first &&
	a.where === b.where &&
	a.onOpen === b.onOpen &&
	a.row.talk === b.row.talk &&
	a.row.mark === b.row.mark;

type LineProps = {
	readonly row: Row;
	readonly current: boolean;
	/** The list's one stop for Tab when none of it is open; the arrow keys go on from there. */
	readonly first: boolean;
	readonly where: string;
	readonly onOpen: (talk: string, byKey: boolean) => void;
};

const Line = memo(function Line({ row, current, first: stop, where, onOpen }: LineProps) {
	const { t } = useMessages(messages);
	const first = row.left
		? t("leftAlone")
		: row.group === "wrong"
			? t("wrong")
			: row.group === "important"
				? t("important")
				: row.writing && row.group !== "unsorted"
					? t("writing")
					: undefined;
	return (
		<li>
			<button
				aria-current={current ? "true" : undefined}
				className={styles.row}
				data-inbox-row={row.talk}
				onClick={(event) => onOpen(row.talk, event.detail === 0)}
				tabIndex={current || stop ? 0 : -1}
				type="button"
			>
				<span className={styles.who} dir="auto">
					{row.who}
				</span>
				<span className={styles.quiet}>{where}</span>
				<span className={styles.line} dir="auto">
					{first === undefined ? null : (
						<span className={styles.first} data-tone={row.writing ? undefined : row.group}>
							{first}
							{" · "}
						</span>
					)}
					{row.line}
				</span>
			</button>
		</li>
	);
}, same);

/** A folded group below the list: its lines are read when it opens. */
export function Folded({
	name,
	title,
	open,
	onOpenChange,
	children,
}: {
	readonly name: string;
	readonly title: string;
	readonly open: boolean;
	readonly onOpenChange: (open: boolean) => void;
	readonly children: ReactNode;
}) {
	return (
		<Collapsible.Root data-inbox-folded={name} onOpenChange={onOpenChange} open={open}>
			<Collapsible.Trigger className={styles.fold}>
				{title}
				<ExpandMoreIcon />
			</Collapsible.Trigger>
			<Collapsible.Panel>{children}</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** What he can filter by: each channel with someone in it, and the mailboxes once he chose Email. */
export function Filters({
	side,
	rows,
	filter,
	onChange,
}: {
	readonly side: Side;
	/** Everything of the open tab. */
	readonly rows: readonly Row[];
	readonly filter: Filter;
	readonly onChange: (filter: Filter) => void;
}) {
	const { t, locale } = useMessages(messages);
	const channelName = useChannelName();
	const count = (channel: Channel) => rows.filter(({ place }) => channelOf(place) === channel).length;
	const channels = channelsOf(side).filter((channel) => channel === filter.channel || count(channel) > 0);
	// One channel, and he sees all of it: there is nothing to choose.
	if (channels.length < 2 && filter.channel === "") return null;
	const chip = (key: string, label: string, number: number, on: boolean, next: Filter) => (
		<Chip.Root
			className={styles.chip}
			key={key}
			render={<button aria-pressed={on} data-inbox-filter={key} onClick={() => onChange(next)} type="button" />}
			variant="outline"
		>
			<Chip.Label>
				{label} {number.toLocaleString(locale)}
			</Chip.Label>
		</Chip.Root>
	);
	const boxes = MAILBOXES.filter((box) => box === filter.box || rows.some(({ place }) => place === box));
	return (
		<>
			<fieldset aria-label={t("filter")} className={styles.filters}>
				{chip("all", t("all"), rows.length, filter.channel === "", { channel: "", box: "" })}
				{channels.map((channel) =>
					chip(channel, channelName(channel), count(channel), filter.channel === channel, { channel, box: "" }),
				)}
			</fieldset>
			{filter.channel === "email" && boxes.length > 1 ? (
				<fieldset aria-label={t("mailboxes")} className={styles.filters}>
					{boxes.map((box) =>
						chip(box, box, rows.filter(({ place }) => place === box).length, filter.box === box, {
							channel: "email",
							box: filter.box === box ? "" : box,
						}),
					)}
				</fieldset>
			) : null}
		</>
	);
}
