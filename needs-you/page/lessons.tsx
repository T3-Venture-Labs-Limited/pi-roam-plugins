// What it learned from him in one Inbox: every lesson with where it comes from, each to change or to take out, and how
// often he used a suggestion as it was. A press on one opens it in place.

import { Button, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import {
	ActionRow,
	AddIcon,
	ErrorLine,
	type Held,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { LESSON_MAX, type Lesson, type Where } from "../lessons/forms.ts";
import { messages } from "../messages.ts";
import type { OwnInbox } from "../own.ts";
import { channelsOf, type Side } from "../sides.ts";
import styles from "./inbox.module.css";
import { useTyped } from "./typed.ts";

/** What the list reads of the owner's object. */
export const LESSONS_READ = ["lessons", "learning"] as const;

type HeldLessons = Held<typeof OwnInbox, typeof LESSONS_READ>;

const FROM = { reject: "lessonReject", change: "lessonChange", me: "lessonMe" } as const;

/** Where a lesson holds, in words. */
function useWhere(): (where: Where) => string {
	const { t } = useMessages(messages);
	return (where) =>
		where === "all"
			? t("whereAll")
			: where === "customers"
				? t("whereCustomers")
				: where === "partners"
					? t("wherePartners")
					: t(where);
}

/** The lessons of Inbox `side`. */
export function Lessons({ held, side }: { readonly held: HeldLessons; readonly side: Side }) {
	const { t, locale } = useMessages(messages);
	const action = useAction(held);
	const whereName = useWhere();
	const { lessons, learning } = held.data;
	/** The open one, as it was then. */
	const [open, setOpen] = useState<Lesson | "new">();
	/** The open one was replaced meanwhile: his text stays, and is a new one when he saves it. */
	const gone = open !== undefined && open !== "new" && !lessons.some(({ id }) => id === open.id);
	const [refused, setRefused] = useState("");
	const [removed, setRemoved] = useState<Lesson>();
	const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
	const act = async (call: Parameters<typeof action.run<{ readonly refused: string }>>[0]): Promise<boolean> => {
		setRefused("");
		const result = await action.run(call);
		if (result.kind !== "done") return false;
		setRefused(result.value.refused);
		return result.value.refused === "";
	};
	const keep = async (id: string, text: string, where: Where) => {
		if (!(await act((ctx) => held.plain.keepLesson({ id, text, where }, ctx)))) return false;
		setRemoved(undefined);
		setOpen(undefined);
		return true;
	};
	const remove = async (lesson: Lesson) => {
		if (!(await act((ctx) => held.plain.removeLesson({ id: lesson.id, gone: true }, ctx)))) return;
		setRemoved(lesson);
		setOpen(undefined);
	};
	const turn = (next: Lesson | "new" | undefined) => {
		setRefused("");
		setOpen(next);
	};
	const editor = (lesson: Lesson | undefined) => (
		<Editor
			key={lesson?.id ?? ""}
			lesson={lesson}
			onClose={() => turn(undefined)}
			onRemove={lesson === undefined || gone ? undefined : () => void remove(lesson)}
			onSave={(text, where) => keep(gone ? "" : (lesson?.id ?? ""), text, where)}
			pending={action.pending}
			problem={refused || action.error}
			side={side}
		/>
	);
	return (
		<div data-inbox-lessons="">
			<RowHeading>{t("lessons")}</RowHeading>
			<RowNote>
				{lessons.length === 0 ? t("lessonsNone") : t("lessonsHint")}
				{learning.used === 0
					? null
					: ` ${t("lessonsUsed", learning.same.toLocaleString(locale), learning.used.toLocaleString(locale))}`}
			</RowNote>
			<RowList>
				{lessons.map((lesson) =>
					open !== undefined && open !== "new" && open.id === lesson.id ? (
						<li key={lesson.id}>{editor(lesson)}</li>
					) : (
						<ValueRow
							data={{ "data-inbox-lesson": lesson.id }}
							description={t("lessonFrom", whereName(lesson.where), t(FROM[lesson.from]), day(lesson.at))}
							key={lesson.id}
							label={<span className={styles.words}>{lesson.text}</span>}
							onChoose={() => turn(lesson)}
							value=""
						/>
					),
				)}
				{gone ? <li>{editor(open)}</li> : null}
				{open === "new" ? (
					<li>{editor(undefined)}</li>
				) : (
					<ActionRow
						data={{ "data-inbox-add-lesson": "" }}
						Icon={AddIcon}
						label={t("lessonAdd")}
						onChoose={() => turn("new")}
					/>
				)}
			</RowList>
			{removed === undefined ? null : (
				<div className={styles.again} data-inbox-removed="">
					<Text className={styles.quiet}>{t("lessonRemoved")}</Text>
					<Button
						data-inbox-lesson-back=""
						density="compact"
						hierarchy="tertiary"
						onClick={() =>
							void act((ctx) => held.plain.removeLesson({ id: removed.id, gone: false }, ctx)).then(
								(done) => done && setRemoved(undefined),
							)
						}
					>
						{t("undo")}
					</Button>
				</div>
			)}
			{open === undefined ? <ErrorLine text={refused || action.error} /> : null}
			{learning.problem === "" ? null : (
				<Text className={styles.bad} data-inbox-lessons-trouble="">
					{t("lessonsTrouble", learning.problem)}
				</Text>
			)}
			{learning.working ? <Text className={styles.quiet}>{t("lessonsWorking")}</Text> : null}
		</div>
	);
}

/** One lesson being written or changed. */
function Editor({
	lesson,
	side,
	pending,
	problem,
	onSave,
	onRemove,
	onClose,
}: {
	readonly lesson: Lesson | undefined;
	readonly side: Side;
	readonly pending: boolean;
	readonly problem: string | undefined;
	readonly onSave: (text: string, where: Where) => Promise<boolean>;
	readonly onRemove: (() => void) | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const whereName = useWhere();
	// Closing the settings doesn't take what he typed.
	const [typed, setTyped] = useTyped(`lesson ${side} ${lesson?.id ?? ""}`, lesson?.text ?? "");
	const text = typed?.text ?? lesson?.text ?? "";
	const [where, setWhere] = useState<Where>(lesson?.where ?? "all");
	const wheres: readonly Where[] = ["all", "customers", "partners", ...channelsOf(side)];
	const same = lesson !== undefined && text.trim() === lesson.text && where === lesson.where;
	return (
		<Stack align="stretch" className={styles.editor} data-inbox-lesson-editor="" gap="small">
			<Field.Root>
				<Field.Label>{t("lessonLabel")}</Field.Label>
				<TextArea
					autoFocus
					data-inbox-lesson-text=""
					maxLength={LESSON_MAX}
					onValueChange={(next: string) => setTyped(next)}
					placeholder={t("lessonExample")}
					rows={2}
					value={text}
				/>
			</Field.Root>
			<RowList>
				<PickRow
					data={{ "data-inbox-lesson-where": "" }}
					label={t("lessonWhere")}
					onPick={setWhere}
					options={wheres.map((value) => ({ value, label: whereName(value) }))}
					value={where}
				/>
			</RowList>
			<ErrorLine text={problem} />
			<div className={styles.controls}>
				{onRemove === undefined ? null : (
					<Button data-inbox-lesson-remove="" disabled={pending} hierarchy="tertiary" onClick={onRemove}>
						{t("lessonRemove")}
					</Button>
				)}
				<span className={styles.grow} />
				<Button
					hierarchy="tertiary"
					onClick={() => {
						setTyped(null);
						onClose();
					}}
				>
					{t("cancel")}
				</Button>
				<Button
					data-inbox-lesson-save=""
					disabled={text.trim() === "" || same}
					onClick={() => void onSave(text.trim(), where).then((done) => done && setTyped(null))}
					pending={pending}
				>
					{t("saveSettings")}
				</Button>
			</div>
		</Stack>
	);
}
