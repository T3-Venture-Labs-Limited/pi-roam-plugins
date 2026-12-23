// The row under a finished answer, with Pi Roam's own (Copy, Quote, the time) as it is: what the run took and cost, the
// thumbs, and the way to the run in Langfuse. For the owner alone, and only when it is sure which run the answer is of.

import { useAction, useHeld, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useMemo, useState } from "react";
import { answerKey } from "../answer-key.ts";
import { messages } from "../messages.ts";
import { type AnswerFigures, OwnAnswer } from "../own.ts";
import { useLangfuse, useNumbers, useOwner } from "./data.ts";
import styles from "./health.module.css";
import { Reasons, Thumbs, useRating } from "./rating.tsx";

const FIGURES = ["figures"] as const;

/** When the answer began: its row's key holds it (`a:<ms>`, and its entry where two began together). */
const startOf = (key: string): number | undefined => {
	const at = /^a:(\d+)(?::|$)/.exec(key)?.[1];
	return at === undefined ? undefined : Number(at);
};

export function Foot(props: AnswerFootProps) {
	const { BuiltIn, answer } = props;
	const owner = useOwner() !== undefined;
	const at = startOf(answer.key);
	const params = useMemo(
		() => (at === undefined ? undefined : { at, key: answerKey(answer.markdown) }),
		[at, answer.markdown],
	);
	const hold = useHeld(OwnAnswer, owner ? params : undefined, FIGURES);
	if (hold.kind !== "ready" || hold.held.data.figures === null) return <BuiltIn {...props} />;
	return <Known {...props} figures={hold.held.data.figures} held={hold.held} />;
}

type Held = Extract<ReturnType<typeof useHeld<typeof OwnAnswer, typeof FIGURES>>, { kind: "ready" }>["held"];

function Known({
	figures,
	held,
	...props
}: AnswerFootProps & { readonly figures: AnswerFigures; readonly held: Held }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const { money, seconds, count } = useNumbers();
	const langfuse = useLangfuse(true);
	const { overlap } = useAction(held);
	const [open, setOpen] = useState(false);
	const id = useId();
	const rating = useRating(figures.rating, async (next) => {
		const done = await overlap((ctx) => held.plain.rate(next, ctx));
		return done.kind === "failed" ? done.error : undefined;
	});
	const { BuiltIn } = props;
	const measured = [
		...(figures.waitMs === null ? [] : [t("wait", seconds(figures.waitMs))]),
		...(figures.speed === 0 ? [] : [t("speed", count(figures.speed))]),
	];
	return (
		<div data-health-foot="">
			<div className={styles.foot}>
				<BuiltIn {...props} />
				<button
					aria-controls={id}
					aria-expanded={open}
					aria-label={t("details")}
					className={styles.figures}
					data-health-figures=""
					onClick={() => setOpen(!open)}
					type="button"
				>
					{(narrow ? [money(figures.cost)] : [...measured, money(figures.cost)]).join(" · ")}
				</button>
				<Thumbs of="answer" state={rating} />
				{langfuse === undefined || narrow ? null : (
					<a
						className={styles.openRun}
						data-health-open=""
						href={`${langfuse}/traces/${figures.trace}`}
						rel="noreferrer"
						target="_blank"
					>
						{t("openRun")}
					</a>
				)}
			</div>
			<div className={styles.parts} data-health-parts="" hidden={!open} id={id}>
				<Parts figures={figures} measured={narrow ? measured : []} />
			</div>
			<Reasons state={rating} />
		</div>
	);
}

function Parts({ figures, measured }: { readonly figures: AnswerFigures; readonly measured: readonly string[] }) {
	const { t } = useMessages(messages);
	const { money, count, time } = useNumbers();
	const models = figures.parts.map(({ model, replies, cost }) => t("modelPart", model, count(replies), money(cost)));
	return [
		...(measured.length === 0 ? [] : [`${measured.join(", ")}.`]),
		t("models", models.join("; ")),
		...(figures.helpers.runs === 0
			? []
			: [t("helpers", count(figures.helpers.runs), figures.helpers.runs === 1, money(figures.helpers.cost))]),
		...(figures.calls === 0 ? [] : [t("calls", count(figures.calls), figures.calls === 1, count(figures.failed))]),
		t("took", time(figures.tookMs)),
	].join(" ");
}
