// 👍 and 👎 with reasons: under an answer, and in the page's list. A press is saved at once; reasons and words follow while
// he gives them.

import { Chip, IconButton, Input } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useRef, useState } from "react";
import { messages, REASON_TEXTS } from "../messages.ts";
import { type Rating, REASONS, type Reason } from "../own.ts";
import styles from "./health.module.css";

type Thumb = Rating["thumb"];
export type Rate = (rating: Rating) => Promise<string | undefined>;

/** What he rates as he sees it: his press shows before the server has it, and stays when the server had an error. */
export function useRating(rating: Rating, rate: Rate) {
	const [own, setOwn] = useState<Rating>();
	const [error, setError] = useState<string>();
	/** The panel is open: he pressed 👎 here just now. */
	const [asking, setAsking] = useState(false);
	const latest = useRef(0);
	const shown = own ?? rating;
	const save = async (next: Rating) => {
		latest.current += 1;
		const mine = latest.current;
		setOwn(next);
		setError(undefined);
		const failed = await rate(next);
		// Only the newest press says how it went.
		if (mine !== latest.current) return;
		if (failed === undefined) setOwn(undefined);
		else {
			setOwn(undefined);
			setError(failed);
		}
	};
	const press = (thumb: Exclude<Thumb, "none">) => {
		const next: Thumb = shown.thumb === thumb ? "none" : thumb;
		setAsking(next === "down");
		void save({
			thumb: next,
			reasons: next === "down" ? shown.reasons : [],
			note: next === "down" ? shown.note : "",
		});
	};
	return { shown, error, asking, setAsking, save, press };
}
export type RatingState = ReturnType<typeof useRating>;

/** The two thumbs. `labels`: what they are of. */
export function Thumbs({ state, of }: { readonly state: RatingState; readonly of: "answer" | "run" }) {
	const { t } = useMessages(messages);
	const texts =
		of === "answer" ? ({ up: "good", down: "bad" } as const) : ({ up: "goodRun", down: "badRun" } as const);
	return (
		<span className={styles.thumbs}>
			{(["up", "down"] as const).map((thumb) => (
				<IconButton
					aria-label={t(texts[thumb])}
					aria-pressed={state.shown.thumb === thumb}
					className={styles.thumb}
					data-health-thumb={thumb}
					key={thumb}
					onClick={() => state.press(thumb)}
					title={t(texts[thumb])}
				>
					<ThumbIcon down={thumb === "down"} />
				</IconButton>
			))}
		</span>
	);
}

/** Why it was bad: shown after 👎, never needed. */
export function Reasons({ state }: { readonly state: RatingState }) {
	const { t } = useMessages(messages);
	const id = useId();
	const { shown, asking, error, save } = state;
	const [words, setWords] = useState<string>();
	const toggle = (reason: Reason) =>
		void save({
			...shown,
			reasons: shown.reasons.includes(reason)
				? shown.reasons.filter((each) => each !== reason)
				: REASONS.filter((each) => each === reason || shown.reasons.includes(each)),
		});
	const keep = () => {
		if (words !== undefined && words !== shown.note) void save({ ...shown, note: words.slice(0, 1_000) });
	};
	return (
		<>
			{error === undefined ? null : <ErrorLine text={error} />}
			{asking && shown.thumb === "down" ? (
				<fieldset className={styles.why} data-health-why="">
					<legend className={styles.whyTitle}>
						<strong>{t("saved")}</strong> <span className={styles.quiet}>{t("skip")}</span>
					</legend>
					<div className={styles.chips}>
						{REASONS.map((reason) => (
							<Chip.Root
								className={styles.chip}
								key={reason}
								render={
									<button
										aria-pressed={shown.reasons.includes(reason)}
										data-health-reason={reason}
										onClick={() => toggle(reason)}
										type="button"
									/>
								}
								variant="outline"
							>
								<Chip.Label>{t(REASON_TEXTS[reason])}</Chip.Label>
							</Chip.Root>
						))}
					</div>
					<Input
						aria-label={t("words")}
						data-health-words=""
						id={id}
						onBlur={keep}
						onChange={(event) => setWords(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
							keep();
							state.setAsking(false);
						}}
						placeholder={t("words")}
						value={words ?? shown.note}
					/>
				</fieldset>
			) : null}
		</>
	);
}

/** Material Symbols' thumb (Apache-2.0, see NOTICE): Pi Roam's own icons have none. */
function ThumbIcon({ down }: { readonly down: boolean }) {
	return (
		<svg
			aria-hidden="true"
			className={styles.thumbIcon}
			data-down={down ? "" : undefined}
			fill="currentColor"
			viewBox="0 0 24 24"
		>
			<path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" />
		</svg>
	);
}
