// How far he is, as the sun: it climbs in the morning and sets in the evening, a step at a time.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { Slot } from "../note.ts";
import styles from "./journal.module.css";

const WIDTH = 560;
const HEIGHT = 84;
const EDGE = 24;
const HORIZON = 80;
const RISE = 52;

/** Where the sun stands at `part` (0 to 1) of the way. */
function pointAt(slot: Slot, part: number): readonly [number, number] {
	const x = EDGE + part * (WIDTH - 2 * EDGE);
	return [x, slot === "evening" ? 18 + RISE * part ** 2 : 70 - RISE * (1 - (1 - part) ** 2)];
}

/** The path as a line of short pieces. */
const pathOf = (slot: Slot): string =>
	Array.from({ length: 41 }, (_, at) => pointAt(slot, at / 40))
		.map(([x, y], at) => `${at === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
		.join("");

export function Sky({ slot, at, of }: { readonly slot: Slot; readonly at: number; readonly of: number }) {
	const { t, locale } = useMessages(messages);
	const point = (step: number) => pointAt(slot, of < 2 ? 0 : step / (of - 1));
	const [x, y] = point(at);
	return (
		<svg
			aria-label={t("progress", (at + 1).toLocaleString(locale), of.toLocaleString(locale))}
			className={styles.sky}
			data-journal-sky={at}
			role="img"
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
		>
			<line className={styles.horizon} x1="0" x2={WIDTH} y1={HORIZON} y2={HORIZON} />
			<path className={styles.arc} d={pathOf(slot)} />
			{Array.from({ length: of }, (_, step) => {
				const [cx, cy] = point(step);
				return (
					<circle
						className={styles.dot}
						cx={cx}
						cy={cy}
						data-passed={step <= at ? "" : undefined}
						key={cx}
						r="3"
					/>
				);
			})}
			<circle className={styles.sun} cx={x} cy={y} r="11" />
		</svg>
	);
}
