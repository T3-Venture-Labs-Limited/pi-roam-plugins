// The Board: the last 30 days of habits, his promises and how they went, and what his notes show. No streak that breaks and
// no score: it shows what was, and what isn't known.

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import { type Board, OwnJournal, type Pattern, type Promised } from "../own.ts";
import { BOARD_READ, type HeldBoard, useDayName, usePress } from "./data.ts";
import styles from "./journal.module.css";
import { Choice, useTicks } from "./parts.tsx";

export function BoardTab() {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnJournal, {}, BOARD_READ);
	if (hold.kind === "unavailable") return <Text data-journal-refused="">{t("notYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	const { board, today } = hold.held.data;
	return (
		<div className={styles.board}>
			{today.problem === "" ? null : (
				<p className={styles.bad} role="alert">
					{t("cantRead", today.problem)}
				</p>
			)}
			<div className={styles.column}>
				<HabitDays board={board} held={hold.held} />
				<section>
					<h2 className={styles.boardTitle}>{t("shows")}</h2>
					<Patterns board={board} />
				</section>
			</div>
			<section>
				<h2 className={styles.boardTitle}>{t("promises")}</h2>
				{board.promises.length === 0 ? <p className={styles.quiet}>{t("promisesNone")}</p> : null}
				{board.promises.map((promise) => (
					<PromiseRow held={hold.held} key={promise.day} promise={promise} />
				))}
			</section>
		</div>
	);
}

/** The days of each habit; today's can be ticked. */
function HabitDays({ board, held }: { readonly board: Board; readonly held: HeldBoard }) {
	const { t, locale } = useMessages(messages);
	const dayName = useDayName();
	const press = usePress(held);
	const { today } = held.data;
	const { shown, tick, problem } = useTicks(today.habits, (name, done) =>
		press((ctx) => held.plain.habit({ day: today.day, name, done }, ctx)),
	);
	const days = board.days.slice(0, -1);
	return (
		<section>
			<h2 className={styles.boardTitle}>{t("last30")}</h2>
			{board.habits.length === 0 ? <p className={styles.quiet}>{t("noHabits")}</p> : null}
			{board.habits.map((habit, at) => {
				const now = shown.find(({ name }) => name === habit)?.done ?? false;
				const count = days.filter(({ done }) => done[at]).length + (now ? 1 : 0);
				return (
					<div className={styles.habit} data-journal-habit={habit} key={habit}>
						<span>{habit}</span>
						<span className={styles.quiet}>{t("days", count.toLocaleString(locale))}</span>
						<div className={styles.cells}>
							{days.map(({ day, written, done }) => {
								const state = done[at] ? "done" : written ? "notTicked" : "nothing";
								const words = t("cell", dayName(day, true), t(state));
								return (
									<span
										aria-label={words}
										className={styles.cell}
										data-is={state}
										key={day}
										role="img"
										title={words}
									/>
								);
							})}
							<button
								aria-label={t("tickToday", habit)}
								aria-pressed={now}
								className={styles.cell}
								data-is={now ? "done" : "today"}
								data-journal-today={habit}
								onClick={() => tick(habit, !now)}
								title={t("tickToday", habit)}
								type="button"
							/>
						</div>
					</div>
				);
			})}
			{problem === "" ? null : (
				<p className={styles.bad} role="alert">
					{t("notSaved", problem)}
				</p>
			)}
			{board.habits.length === 0 ? null : (
				<div className={styles.legend}>
					{(
						[
							["done", "done"],
							["notTicked", "notTicked"],
							["nothing", "nothing"],
							["today", "todayTick"],
						] as const
					).map(([is, words]) => (
						<span key={is}>
							<i className={styles.cell} data-is={is} /> {t(words)}
						</span>
					))}
				</div>
			)}
		</section>
	);
}

/** A promise and how it went; without an answer he gives one here. */
function PromiseRow({ promise, held }: { readonly promise: Promised; readonly held: HeldBoard }) {
	const { t } = useMessages(messages);
	const dayName = useDayName();
	const press = usePress(held);
	const [problem, setProblem] = useState("");
	const { day, text, kept, block } = promise;
	return (
		<div className={styles.promise} data-journal-promise={day}>
			<span className={styles.quiet}>{dayName(day, true)}</span>
			<div>
				<p>{text}</p>
				{kept === "" ? (
					<Choice
						label={t("promiseOpen")}
						name={`promise-${day}`}
						onChoose={(value) =>
							void press((ctx) => held.plain.kept({ day, kept: value, block: "" }, ctx)).then(setProblem)
						}
						options={[
							{ value: "yes", label: t("yes") },
							{ value: "partly", label: t("partly") },
							{ value: "no", label: t("noThen") },
						]}
						value=""
					/>
				) : (
					<p className={styles.quiet} data-journal-kept={kept}>
						<span className={styles.went} data-is={kept} />
						{t(kept === "no" ? "noThen" : kept)}
						{block === "" ? "" : `. ${t("inTheWayWas", block)}`}
					</p>
				)}
				{problem === "" ? null : (
					<p className={styles.bad} role="alert">
						{t("notSaved", problem)}
					</p>
				)}
			</div>
		</div>
	);
}

function Patterns({ board }: { readonly board: Board }) {
	const { t, locale } = useMessages(messages);
	const n = (count: number) => count.toLocaleString(locale);
	const wordsOf = (pattern: Pattern): string => {
		switch (pattern.kind) {
			case "pair":
				return t(
					"pair",
					pattern.a,
					pattern.b,
					n(pattern.both),
					n(pattern.withA),
					n(pattern.other),
					n(pattern.without),
				);
			case "rare":
				return t("rare", pattern.habit, n(pattern.done), n(pattern.of));
			case "promises":
				return t("went", n(pattern.yes), n(pattern.yes + pattern.partly + pattern.no), n(pattern.partly));
			case "block":
				return t("blocked", pattern.block, n(pattern.times), n(pattern.of));
		}
	};
	if (board.patterns.length === 0) return <p className={styles.quiet}>{t("showsNone")}</p>;
	return (
		<>
			{board.patterns.map((pattern) => (
				<p className={styles.pattern} data-journal-pattern={pattern.kind} key={pattern.kind}>
					{wordsOf(pattern)}
				</p>
			))}
			<p className={styles.quiet}>{t("showsNote", n(board.counted))}</p>
		</>
	);
}
