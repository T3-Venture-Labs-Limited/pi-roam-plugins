// The Wall: every line of every note as a block, and below it the note he chose.

import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, useState } from "react";
import { messages } from "../messages.ts";
import { type NoteView, OwnMemory } from "../own.ts";
import { Form, Found, idOfNote, Key, LineRow, strong, useFound } from "./lines.tsx";
import styles from "./memory.module.css";
import { markOf, toneOf, usePress, useShared } from "./shared.tsx";
import type { Memory } from "./world.ts";

export function Wall() {
	const { t, locale } = useMessages(messages);
	const { held, notes, world, marks, focus, focusOn, route, tip, edit } = useShared();
	const { questions } = held.data;
	const chosen = notes.find((note) => idOfNote(world.places, { note }) === route.value.at) ?? notes[0];
	const found = useFound();
	const open = (note: NoteView) => {
		edit(undefined);
		route.replace({ tab: "wall", at: idOfNote(world.places, { note }) });
	};
	const at = ({ target }: MouseEvent): Memory | undefined =>
		target instanceof HTMLElement && target.dataset.block !== undefined
			? world.memories[Number(target.dataset.block)]
			: undefined;
	return (
		<div className={styles.scroll} data-memory-wall="">
			<div className={styles.wall}>
				{notes.map((note) => {
					const lines = world.memories.filter((memory) => memory.note === note);
					const waits = questions.filter((question) => question.note === note.title).length;
					return (
						<div
							className={styles.row}
							data-memory-note={note.title}
							data-on={note === chosen && marks.kind === "none" ? "" : undefined}
							key={note.file}
						>
							<button className={styles.name} onClick={() => open(note)} type="button">
								{note.title}
								{waits === 0 ? null : (
									<span
										aria-label={t("waiting", waits.toLocaleString(locale), waits === 1)}
										className={styles.count}
										role="img"
									>
										{waits.toLocaleString(locale)}
									</span>
								)}
							</button>
							{/* The note below has every one of them as text, with the same buttons for the keyboard. */}
							{/* biome-ignore lint/a11y: a picture of the list below, for the pointer alone. */}
							<div
								aria-hidden="true"
								className={styles.cells}
								onClick={(event) => {
									const memory = at(event);
									if (memory === undefined) return;
									open(memory.note);
									focusOn(memory.key);
								}}
								onMouseLeave={() => tip(undefined)}
								onMouseOver={(event) => tip(at(event), event.target as Element)}
							>
								{lines.map((memory, index) => (
									<span
										className={`${styles.cell} ${toneOf(memory, questions)}`}
										data-at={focus?.key === memory.key ? "" : undefined}
										data-block={memory.at}
										data-last={memory.line.always && lines[index + 1]?.line.always === false ? "" : undefined}
										data-mark={markOf(memory, marks)}
										key={memory.key}
										style={marks.kind === "none" ? strong(memory.line.date) : undefined}
									/>
								))}
							</div>
						</div>
					);
				})}
				<div className={styles.under}>
					<span className={styles.quiet} data-memory-readout="">
						{marks.kind === "none" ? t("pointAt", world.memories.length.toLocaleString(locale)) : found}
					</span>
					<Key old />
				</div>
			</div>
			<div className={styles.lines}>
				<div className={styles.note}>
					{marks.kind !== "none" ? (
						<Found quiet />
					) : chosen === undefined ? null : (
						<Note key={chosen.file} note={chosen} />
					)}
				</div>
			</div>
		</div>
	);
}

const VAULT_READ = ["vault"] as const;

/** About how long a line is, to say how many more fit. */
const USUAL = 110;

function Note({ note }: { readonly note: NoteView }) {
	const { t, locale } = useMessages(messages);
	const { held, world, route } = useShared();
	const [adding, setAdding] = useState(false);
	const { title, kind, folders, used, limit, problem } = note;
	const waits = held.data.questions.filter((question) => question.note === title);
	const place = [...world.places.values()].find((each) => each.note === note);
	const groups = new Map<string, Memory[]>();
	for (const memory of world.memories) {
		if (memory.note !== note) continue;
		const head =
			kind === "project" && memory.line.always ? t("inEvery", title) : nameOf(memory.line.head, t("details"));
		groups.set(head, [...(groups.get(head) ?? []), memory]);
	}
	const hold = useHeld(OwnMemory, {}, VAULT_READ);
	const vault = hold.kind === "ready" ? hold.held.data.vault : "";
	const link = `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(`Memory/${note.file.replace(/\.md$/, "")}`)}`;
	return (
		<article data-memory-open={title}>
			<header className={styles.top}>
				<h2 className={styles.heading}>{title}</h2>
				<span className={styles.quiet}>
					{kind === "about" ? t("inEveryChat") : kind === "project" ? folders.join(", ") : t("whenNeeded")}
				</span>
				<span className={styles.end}>
					{waits[0] === undefined ? null : (
						<button
							className={styles.act}
							data-memory-settle-note=""
							onClick={() => route.go({ tab: "settle", at: waits[0]!.id })}
							type="button"
						>
							{t("settleCount", waits.length.toLocaleString(locale))}
						</button>
					)}
					{place === undefined ? null : (
						<button
							className={styles.act}
							data-memory-on-map=""
							onClick={() => route.go({ tab: "map", at: place.id })}
							type="button"
						>
							{t("onMap")}
						</button>
					)}
					<button className={styles.act} data-memory-add="" onClick={() => setAdding(!adding)} type="button">
						{t("add")}
					</button>
					<a data-memory-obsidian="" href={link}>
						{t("obsidian")}
					</a>
				</span>
			</header>
			{problem === "" ? null : <p className={styles.why}>{problem}</p>}
			{limit === 0 ? null : <Fill limit={limit} used={used} />}
			{adding ? <Add note={note} onClose={() => setAdding(false)} /> : null}
			{[...groups].map(([head, lines]) => (
				<section key={head}>
					<h3 className={styles.group}>{head}</h3>
					<ul className={styles.list}>
						{lines.map((memory) => (
							<LineRow here={place} key={memory.key} memory={memory} />
						))}
					</ul>
				</section>
			))}
		</article>
	);
}

/** A heading without its signs. */
const nameOf = (head: string, none: string): string => head.replace(/^#+ */, "") || none;

/** How full the part is that chats always get. */
function Fill({ used, limit }: { readonly used: number; readonly limit: number }) {
	const { t, locale } = useMessages(messages);
	const hot = used > limit * 0.9;
	const room = Math.max(1, Math.round((limit - used) / USUAL));
	return (
		<div className={styles.fill} data-hot={hot ? "" : undefined} data-memory-fill="">
			<i>
				<b style={{ inlineSize: `${Math.min(100, (100 * used) / limit)}%` }} />
			</i>
			{used > limit ? t("tooLong") : hot ? t("almostFull") : t("room", room.toLocaleString(locale))}
		</div>
	);
}

function Add({ note, onClose }: { readonly note: NoteView; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { press, pending } = usePress();
	const { heads, kind, title, file } = note;
	const usual = (kind === "project" && heads.findLast((head) => head !== "## Always")) || heads.at(-1) || "";
	const [head, setHead] = useState(usual);
	return (
		<Form
			act={t("remember")}
			label={t("addWhat")}
			onCancel={onClose}
			onDone={async (text) => {
				if (await press((plain, ctx) => plain.add({ file, head, text }, ctx), t("saidRemembered", title)))
					onClose();
			}}
			pending={pending}
		>
			{heads.length < 2 ? null : (
				<select
					aria-label={t("addWhere")}
					className={styles.select}
					data-memory-where=""
					onChange={(event) => setHead(event.target.value)}
					value={head}
				>
					{heads.map((each) => (
						<option key={each} value={each}>
							{kind === "project" && each === "## Always" ? t("inEvery", title) : nameOf(each, t("details"))}
						</option>
					))}
				</select>
			)}
		</Form>
	);
}
