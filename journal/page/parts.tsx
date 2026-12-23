// Small parts of the page: a choice of one, the habits, and an exercise's timer.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import type { Today } from "../own.ts";
import styles from "./journal.module.css";

/** One of `options`, each a press; the pressed one again takes it back where `clear` is given. */
export function Choice<T extends string>({
	label,
	hidden = false,
	name,
	options,
	value,
	onChoose,
}: {
	readonly label: string;
	/** The label is for screen readers alone: a heading says it. */
	readonly hidden?: boolean;
	readonly name: string;
	readonly options: readonly { readonly value: T; readonly label: string }[];
	readonly value: string;
	readonly onChoose: (value: T) => void;
}) {
	return (
		<fieldset className={styles.choice} data-journal-choice={name}>
			<legend className={hidden ? styles.unseen : styles.choiceLabel}>{label}</legend>
			<div className={styles.options}>
				{options.map((option) => (
					<button
						aria-pressed={option.value === value}
						className={styles.option}
						data-journal-option={option.value}
						key={option.value}
						onClick={() => onChoose(option.value)}
						type="button"
					>
						{option.label}
					</button>
				))}
			</div>
		</fieldset>
	);
}

/** The mark of something done. */
export const Mark = () => (
	<span aria-hidden="true" className={styles.mark}>
		<svg viewBox="0 0 16 16">
			<title>✓</title>
			<path d="M3 8.5l3.4 3.4L13 5" />
		</svg>
	</span>
);

/** Something to tick. */
export function Tick({
	label,
	on,
	name,
	onChange,
}: {
	readonly label: string;
	readonly on: boolean;
	readonly name: string;
	readonly onChange: (on: boolean) => void;
}) {
	return (
		<button
			aria-pressed={on}
			className={styles.tick}
			data-journal-tick={name}
			onClick={() => onChange(!on)}
			type="button"
		>
			<Mark />
			<span>{label}</span>
		</button>
	);
}

/** The habits of today, ticked in the note as he taps. */
export function Habits({
	habits,
	onTick,
}: {
	readonly habits: Today["habits"];
	readonly onTick: (name: string, done: boolean) => Promise<string>;
}) {
	const { shown, tick, problem } = useTicks(habits, onTick);
	const { t } = useMessages(messages);
	return (
		<div>
			{shown.map(({ name, done }) => (
				<Tick key={name} label={name} name={name} on={done} onChange={(on) => tick(name, on)} />
			))}
			{problem === "" ? null : (
				<p className={styles.bad} role="alert">
					{t("notSaved", problem)}
				</p>
			)}
		</div>
	);
}

/** The habits with his last taps on top, until the note says the same. */
export function useTicks(habits: Today["habits"], onTick: (name: string, done: boolean) => Promise<string>) {
	const [tapped, setTapped] = useState<Readonly<Record<string, boolean>>>({});
	const [problem, setProblem] = useState("");
	const tick = (name: string, done: boolean) => {
		setTapped((before) => ({ ...before, [name]: done }));
		setProblem("");
		void onTick(name, done).then((why) => {
			setProblem(why);
			setTapped((before) => {
				// A later tap on the same one is still under way.
				if (before[name] !== done) return before;
				const { [name]: _old, ...rest } = before;
				return rest;
			});
		});
	};
	return { shown: habits.map(({ name, done }) => ({ name, done: tapped[name] ?? done })), tick, problem };
}

const SECOND = 1_000;

/** A timer of `minutes`: started by him, never by itself. */
export function Timer({ minutes, onEnd }: { readonly minutes: number; readonly onEnd: () => void }) {
	const { t, locale } = useMessages(messages);
	const [end, setEnd] = useState<number>();
	const [now, setNow] = useState(0);
	const left = end === undefined ? undefined : Math.max(0, Math.ceil((end - now) / SECOND));
	const over = left === 0;
	useEffect(() => {
		if (end === undefined || over) return;
		const timer = setInterval(() => setNow(Date.now()), SECOND / 4);
		return () => clearInterval(timer);
	}, [end, over]);
	useEffect(() => {
		if (over) onEnd();
	}, [over, onEnd]);
	if (left === undefined)
		return (
			<Button
				data-journal-timer="start"
				hierarchy="secondary"
				onClick={() => {
					const start = Date.now();
					setNow(start);
					setEnd(start + minutes * 60 * SECOND);
				}}
			>
				{t("startTimer", minutes.toLocaleString(locale))}
			</Button>
		);
	const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
	return (
		<div className={styles.timer} data-journal-timer={over ? "over" : "runs"}>
			<span aria-hidden="true" className={styles.breath} data-runs={over ? undefined : ""} />
			<span role="timer">{over ? t("timeUp") : t("left", clock)}</span>
		</div>
	);
}
