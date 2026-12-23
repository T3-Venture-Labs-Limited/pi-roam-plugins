// Remembered lines as text: a line with who said it and when, its buttons, and the field to change it. The same on every tab.

import { Button, TextArea } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { withoutOrigin } from "../origin.ts";
import { LINE_MAX } from "../own.ts";
import styles from "./memory.module.css";
import { lineOf, strengthOf, toneOf, useDay, usePress, useShared, waitsFor } from "./shared.tsx";
import type { Memory, Place } from "./world.ts";

/** The style that gives an element a line's strength. */
export const strong = (date: string): CSSProperties => ({ "--o": strengthOf(date) }) as CSSProperties;

/** A line's words: bold, code, what was looked for, and names that open the Map; those of `here` stay plain. */
export function Words({ text, here }: { readonly text: string; readonly here?: Place | undefined }) {
	const { world, marks, route } = useShared();
	const words = withoutOrigin(text);
	const looked = marks.kind === "find" ? marks.words : "";
	const own = useMemo(() => /^\*\*(.+?)\*\*/.exec(words)?.[1], [words]);
	const cut = (part: string): ReactNode => {
		if (looked !== "") return <Marked looked={looked} text={part} />;
		let at = 0;
		return world.named(part).map(({ text: piece, place }) => {
			at += piece.length;
			// A line about someone doesn't lead to itself.
			if (place === undefined || place === here || piece === own) return <Fragment key={at}>{piece}</Fragment>;
			const open = () => route.go({ tab: "map", at: place.id });
			return (
				// Not in the order of Tab: a page has hundreds, and the Map has each of them.
				// biome-ignore lint/a11y/useSemanticElements: a button's words can't break over two lines.
				<span
					className={styles.link}
					data-memory-name={place.id}
					key={at}
					onClick={open}
					onKeyDown={(event) => event.key === "Enter" && open()}
					role="link"
					tabIndex={-1}
				>
					{piece}
				</span>
			);
		});
	};
	let at = 0;
	return words.split(/(\*\*.+?\*\*|\x60[^\x60]+\x60)/).map((part) => {
		at += part.length + 1;
		if (/^\*\*.+\*\*$/.test(part)) return <strong key={at}>{cut(part.slice(2, -2).replaceAll("`", ""))}</strong>;
		if (/^\x60.+\x60$/.test(part)) return <code key={at}>{cut(part.slice(1, -1))}</code>;
		return <Fragment key={at}>{cut(part)}</Fragment>;
	});
}

/** `text` with every `looked` in it marked. */
function Marked({ text, looked }: { readonly text: string; readonly looked: string }) {
	const parts: ReactNode[] = [];
	const low = text.toLowerCase();
	const want = looked.toLowerCase();
	let from = 0;
	for (let at = low.indexOf(want); at >= 0; at = low.indexOf(want, from)) {
		parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + want.length)}</mark>);
		from = at + want.length;
	}
	return [...parts, text.slice(from)];
}

/** Who said a line and when. */
export function useFrom(): (memory: Memory) => string {
	const { t } = useMessages(messages);
	const day = useDay();
	return ({ line }) => (line.by === "" ? t("undated") : `${t(line.by)}, ${day(line.date)}`);
}

/** What can be done to a line. `still`: also that it holds; the buttons then stay in view. */
export function Acts({ memory, still = false }: { readonly memory: Memory; readonly still?: boolean }) {
	const { t } = useMessages(messages);
	const { held, route, edit } = useShared();
	const { press, pending } = usePress();
	const waits = waitsFor(memory.line, held.data.questions);
	const line = lineOf(memory);
	return (
		<span className={styles.acts} data-stay={still ? "" : undefined}>
			{still ? (
				<button
					className={styles.act}
					data-memory-still=""
					disabled={pending}
					onClick={() => press((plain, ctx) => plain.confirm(line, ctx), t("saidStill"))}
					type="button"
				>
					{t("stillTrue")}
				</button>
			) : null}
			{waits < 0 ? null : (
				<button
					className={styles.act}
					data-memory-settle=""
					onClick={() => route.go({ tab: "settle", at: held.data.questions[waits]!.id })}
					type="button"
				>
					{t("settle")}
				</button>
			)}
			<button className={styles.act} data-memory-change="" onClick={() => edit(memory.key)} type="button">
				{t("change")}
			</button>
			<button
				className={styles.act}
				data-memory-forget=""
				disabled={pending}
				onClick={() => press((plain, ctx) => plain.forget(line, ctx), t("saidForgotten"))}
				type="button"
			>
				{t("forget")}
			</button>
		</span>
	);
}

/** The field that puts other words in a line's place. */
export function Change({ memory }: { readonly memory: Memory }) {
	const { t } = useMessages(messages);
	const { edit, draft } = useShared();
	const { press, pending } = usePress();
	const was = withoutOrigin(memory.line.text);
	const close = () => edit(undefined);
	return (
		<Form
			act={t("save")}
			label={t("thisLine")}
			note={t("yourWords")}
			onCancel={close}
			onText={(text) => {
				draft.current = text;
			}}
			onDone={async (to) => {
				// Saving changes the line: then nothing he typed is lost.
				draft.current = "";
				if (
					to === was ||
					(await press((plain, ctx) => plain.change({ ...lineOf(memory), to }, ctx), t("saidChanged")))
				)
					close();
			}}
			pending={pending}
			text={was}
		/>
	);
}

/** A field with its two buttons. Ctrl+Enter saves and Escape leaves it. */
export function Form({
	act,
	children,
	label,
	note,
	onCancel,
	onDone,
	onText,
	pending,
	text: first = "",
}: {
	readonly act: string;
	readonly children?: ReactNode;
	readonly label: string;
	readonly note?: string;
	readonly onCancel: () => void;
	readonly onDone: (text: string) => void;
	readonly onText?: (text: string) => void;
	readonly pending: boolean;
	readonly text?: string;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(first);
	const field = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		field.current?.focus();
		field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
	}, []);
	const done = () => {
		if (text.trim() !== "" && !pending) onDone(text.trim());
	};
	return (
		<div className={styles.form}>
			<TextArea
				aria-label={label}
				data-memory-text=""
				maxLength={LINE_MAX}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.stopPropagation();
						onCancel();
					} else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) done();
				}}
				onValueChange={(next) => {
					setText(next);
					onText?.(next);
				}}
				placeholder={first === "" ? label : undefined}
				ref={field}
				rows={3}
				value={text}
			/>
			<div className={styles.buttons}>
				{children}
				<Button data-memory-save="" disabled={text.trim() === ""} onClick={done} pending={pending}>
					{act}
				</Button>
				<Button hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
				{note === undefined ? null : <span className={styles.quiet}>{note}</span>}
			</div>
		</div>
	);
}

/** A line of a list. `named`: with the note it is from. */
export function LineRow({
	memory,
	here,
	named = false,
}: {
	readonly memory: Memory;
	readonly here?: Place | undefined;
	readonly named?: boolean;
}) {
	const { held, editing, focus, route, world } = useShared();
	const from = useFrom();
	const row = useRef<HTMLLIElement>(null);
	const at = focus?.key === memory.key ? focus.turn : undefined;
	useEffect(() => {
		if (at !== undefined) row.current?.scrollIntoView({ block: "end" });
	}, [at]);
	return (
		<li
			className={`${styles.line} ${toneOf(memory, held.data.questions)}`}
			data-at={at === undefined ? undefined : ""}
			data-memory-line={memory.at}
			ref={row}
			style={strong(memory.line.date)}
		>
			<i />
			{editing === memory.key ? (
				<Change memory={memory} />
			) : (
				<>
					<div className={styles.words}>
						<Words here={here} text={memory.line.text} />
						{named ? (
							<>
								{" "}
								<button
									className={styles.from}
									onClick={() => route.go({ tab: "wall", at: idOfNote(world.places, memory) })}
									type="button"
								>
									{memory.note.title}
								</button>
							</>
						) : null}
					</div>
					<div className={styles.meta}>
						<span className={styles.date}>{from(memory)}</span>
						<Acts memory={memory} />
					</div>
				</>
			)}
		</li>
	);
}

/** What a note is called in the address: a project's place, else its title. */
export function idOfNote(places: ReadonlyMap<string, Place>, { note }: Pick<Memory, "note">): string {
	for (const place of places.values()) if (place.note === note) return place.id;
	return slugOf(note.title);
}

export const slugOf = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "x";

/** What the colours mean. */
export function Key({ old = false }: { readonly old?: boolean }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.key}>
			<span>
				<i className={styles.you} />
				{t("youSaid")}
			</span>
			<span>
				<i className={styles.file} />
				{t("fromFile")}
			</span>
			{old ? (
				<span>
					<i className={styles.you} style={strong("2000-01-01")} />
					{t("old")}
				</span>
			) : null}
			<span>
				<i className={styles.waits} />
				{t("tabSettle")}
			</span>
		</div>
	);
}

/** What the box at the top came to, in words. */
export function useFound(): ReactNode {
	const { marks } = useShared();
	const { t, locale } = useMessages(messages);
	const count = marks.hits.size;
	const number = count.toLocaleString(locale);
	if (marks.kind === "find") return count === 1 ? t("foundOne", marks.words) : t("foundMany", number, marks.words);
	if (marks.why !== "") return t("cantTry", marks.why);
	if (count === 0) return `${t("wouldNone")}${t("wouldTop", marks.project)}`;
	return (
		<>
			<strong>{t("wouldAdd", number, count === 1)}</strong>
			{t("wouldTop", marks.project)}
		</>
	);
}

/** The lines the box at the top found, the surest first. */
export function Found({ quiet = false }: { readonly quiet?: boolean }) {
	const { marks, world } = useShared();
	const found = useFound();
	const order = [...marks.hits];
	const lines = world.memories.filter(({ key }) => marks.hits.has(key));
	if (marks.kind === "try") lines.sort((one, other) => order.indexOf(one.key) - order.indexOf(other.key));
	return (
		<>
			{quiet ? null : <p className={styles.quiet}>{found}</p>}
			<ul className={styles.list} data-memory-found="">
				{lines.map((memory) => (
					<LineRow key={memory.key} memory={memory} named />
				))}
			</ul>
		</>
	);
}
