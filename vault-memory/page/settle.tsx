// To settle: what contradicts itself or isn't clear. Two sides with their dates; he picks one, both, or writes what is right.

import { Button } from "@earendil-works/elanor-react";
import { useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import type { QuestionView } from "../own.ts";
import { vaultWeb } from "../web-plugin.ts";
import { Form, Words } from "./lines.tsx";
import styles from "./memory.module.css";
import { todayHere, toneBy, useDay, usePress, useShared } from "./shared.tsx";

/** The questions he put aside in this visit: they come last. */
const Later = vaultWeb.pageSlot<readonly string[]>("later", { initial: [] });

const PICKS = ["first", "second"] as const;

export function Settle() {
	const { t } = useMessages(messages);
	const { held, route } = useShared();
	const { press, pending } = usePress();
	const [later, setLater] = usePageSlot(Later);
	const questions = held.data.questions.toSorted((one, other) => later.indexOf(one.id) - later.indexOf(other.id));
	/** Where the open one stood: when it is settled, the one that takes its place opens. */
	const stood = useRef(0);
	const found = questions.findIndex(({ id }) => id === route.value.at);
	const at = found >= 0 ? found : Math.max(0, Math.min(stood.current, questions.length - 1));
	useEffect(() => {
		stood.current = at;
	}, [at]);
	const question = questions[at];
	const [writing, setWriting] = useState<string>();
	const box = useRef<HTMLDivElement>(null);
	const open = (next: QuestionView | undefined) => route.replace({ tab: "settle", at: next?.id ?? "" });
	const settle = async (pick: "first" | "second" | "both" | "own", text = "") => {
		if (question === undefined) return false;
		const kept = pick !== "both" && pick !== "own" && PICKS.indexOf(pick) === question.use;
		const done = t(pick === "both" ? "saidBoth" : pick === "own" ? "saidSaved" : kept ? "saidKept" : "saidUsed");
		return press((plain, ctx) => plain.settle({ question: question.id, pick, text }, ctx), done);
	};

	// 1 and 2 choose a side and the arrows go through the list, while nothing else on the page has the keyboard.
	const keys = useRef<(event: KeyboardEvent) => void>(undefined);
	useEffect(() => {
		keys.current = (event) => {
			if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || question === undefined) return;
			// While he writes an answer of his own, a number is only a letter.
			if (writing === question.id) return;
			const { activeElement } = document;
			const page = box.current?.closest("[data-memory]");
			if (activeElement !== null && activeElement !== document.body && !page?.contains(activeElement)) return;
			if (activeElement?.matches("input, textarea, select, [contenteditable]")) return;
			const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
			if (event.key === "1" || event.key === "2") void settle(PICKS[Number(event.key) - 1]!);
			else if (step !== undefined) open(questions[Math.max(0, Math.min(questions.length - 1, at + step))]);
			else return;
			event.preventDefault();
		};
	});
	useEffect(() => {
		const pressed = (event: KeyboardEvent) => keys.current?.(event);
		document.addEventListener("keydown", pressed);
		return () => document.removeEventListener("keydown", pressed);
	}, []);
	useEffect(() => {
		if (question !== undefined)
			box.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [question]);

	if (question === undefined)
		return (
			<div className={styles.note} data-memory-settled="">
				<h2 className={styles.heading}>{t("allSettled")}</h2>
				<p className={styles.why}>{t("allSettledLine")}</p>
			</div>
		);
	return (
		<div className={styles.two} data-memory-question={question.title} ref={box}>
			<nav aria-label={t("tabSettle")} className={styles.side}>
				{questions.map((each) => (
					<button
						aria-current={each === question ? "true" : undefined}
						className={styles.pick}
						data-memory-pick={each.title}
						key={each.id}
						onClick={() => open(each)}
						type="button"
					>
						<strong>{each.title}</strong>
						<span className={styles.quiet}>{each.note}</span>
					</button>
				))}
			</nav>
			<div className={styles.question}>
				<div>
					<h2 className={styles.heading}>{question.title}</h2>
					<Axis question={question} />
					<div className={styles.pair}>
						{question.sides.map((side, index) => (
							<Card
								index={index}
								key={PICKS[index]}
								onPick={() => void settle(PICKS[index]!)}
								pending={pending}
								side={side}
								used={question.use === index}
							/>
						))}
					</div>
					{question.why === "" ? null : (
						<p className={styles.why}>
							<Words text={question.why} />
						</p>
					)}
					{writing === question.id ? (
						<Form
							act={t("save")}
							label={t("whatIsRight")}
							onCancel={() => setWriting(undefined)}
							onDone={async (text) => {
								if (await settle("own", text)) setWriting(undefined);
							}}
							pending={pending}
						/>
					) : (
						<div className={styles.buttons}>
							<Button
								data-memory-both=""
								disabled={pending}
								hierarchy="secondary"
								onClick={() => void settle("both")}
							>
								{t("both")}
							</Button>
							<Button data-memory-own="" hierarchy="secondary" onClick={() => setWriting(question.id)}>
								{t("other")}
							</Button>
							{questions.length < 2 ? null : (
								<Button
									data-memory-later=""
									hierarchy="tertiary"
									onClick={() => {
										const next = questions[at + 1] ?? questions[0];
										setLater((now) => [...now.filter((id) => id !== question.id), question.id]);
										open(next);
									}}
								>
									{t("later")}
								</Button>
							)}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

function Card({
	side,
	index,
	used,
	pending,
	onPick,
}: {
	readonly side: QuestionView["sides"][number];
	readonly index: number;
	readonly used: boolean;
	readonly pending: boolean;
	readonly onPick: () => void;
}) {
	const { t } = useMessages(messages);
	const day = useDay();
	const who = t(side.by === "you" ? "youSaid" : side.by === "file" ? "fromFile" : "fromNobody");
	return (
		<button
			className={`${styles.card} ${toneBy(side.by)}`}
			data-memory-side={index}
			disabled={pending}
			onClick={onPick}
			type="button"
		>
			<span className={styles.words}>{side.text.replace(/\*\*/g, "")}</span>
			<span className={styles.quiet}>
				{side.by === "" ? day(side.date) : `${who}, ${day(side.date)}`}
				{side.where === "" ? "" : ` · ${side.where}`}
				{used ? ` · ${t("inUse")}` : ""}
			</span>
			<span className={styles.use}>
				{t(used ? "keepThis" : "useThis")}
				<kbd>{index + 1}</kbd>
			</span>
		</button>
	);
}

/** How far apart two names on the line must be to be read, in percent. */
const APART = 20;
const DAY_MS = 24 * 60 * 60_000;

/** When each side was said. */
function Axis({ question }: { readonly question: QuestionView }) {
	const { t } = useMessages(messages);
	const day = useDay();
	const today = Date.parse(todayHere());
	const dates = question.sides.map(({ date }) => Date.parse(date));
	const first = Math.min(...dates);
	const span = Math.max(today - first, 6 * DAY_MS);
	const at = dates.map((date) => 9 + (76 * (date - first)) / span);
	if (Math.abs(at[0]! - at[1]!) < APART) {
		if (at[0]! <= at[1]!) at[1] = at[0]! + APART;
		else at[0] = at[1]! + APART;
	}
	const place = (left: number): CSSProperties => ({ left: `${left}%` });
	return (
		<div aria-hidden="true" className={`${styles.axis} ${styles.quiet}`}>
			{question.sides.map((side, index) => (
				<span className={toneBy(side.by)} key={PICKS[index]} style={place(at[index]!)}>
					{side.by === "" ? day(side.date) : `${t(side.by === "you" ? "youSaid" : "fromFile")}, ${day(side.date)}`}
					<i />
				</span>
			))}
			{Math.max(...at) > 78 ? null : (
				<span className={styles.now} style={place(93)}>
					{t("today")}
					<i />
				</span>
			)}
		</div>
	);
}
