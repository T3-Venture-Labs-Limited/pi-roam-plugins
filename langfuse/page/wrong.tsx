// The runs that went wrong in the week, all or of one kind, each with the way to its answer and thumbs of its own.

import { Button } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { ListedRun, Trouble } from "../own.ts";
import { useNumbers } from "./data.ts";
import type { HeldHealth, Moves } from "./health.tsx";
import styles from "./page.module.css";
import { Reasons, Thumbs, useRating } from "./rating.tsx";
import { countsOf, kindText } from "./week.tsx";

/** How many runs show before he asks for more. */
const LISTED = 40;

export function Wrong({
	runs,
	held,
	route,
}: {
	readonly runs: readonly ListedRun[];
	readonly held: HeldHealth;
	readonly route: Moves;
}) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const [shown, setShown] = useState(LISTED);
	const { kind } = route.value;
	const picked = kind === "" ? runs : runs.filter(({ troubles }) => troubles.includes(kind));
	const left = picked.length - shown;
	const pick = (next: Trouble | "") => route.replace({ ...route.value, kind: next });
	if (runs.length === 0) return <p className={styles.nothing}>{t("noWrongRuns")}</p>;
	return (
		<>
			<fieldset aria-label={t("byKind")} className={styles.chips}>
				{([["", runs.length], ...countsOf(runs)] as const).map(([each, n]) => (
					<button
						aria-pressed={kind === each}
						className={styles.chip}
						data-health-pick={each}
						key={each}
						onClick={() => pick(each)}
						type="button"
					>
						{each === "" ? t("allKinds") : t(kindText(each))} <span>{count(n)}</span>
					</button>
				))}
			</fieldset>
			<div aria-hidden="true" className={styles.runHead}>
				<span>{t("chat")}</span>
				<span>{t("why")}</span>
				<span>{t("when")}</span>
				<span>{t("cost")}</span>
				<span>{t("rate")}</span>
			</div>
			<ul className={styles.runs}>
				{picked.slice(0, shown).map((run) => (
					<Run held={held} key={run.trace} run={run} />
				))}
			</ul>
			{left > 0 ? (
				<Button data-health-more="" hierarchy="tertiary" onClick={() => setShown(shown + LISTED)}>
					{t("showMore", count(Math.min(LISTED, left)))}
				</Button>
			) : null}
		</>
	);
}

function Run({ run, held }: { readonly run: ListedRun; readonly held: HeldHealth }) {
	const { t } = useMessages(messages);
	const { money, when } = useNumbers();
	const { overlap } = useAction(held);
	const rating = useRating(run.rating, async (next) => {
		const done = await overlap((ctx) => held.plain.rate({ trace: run.trace, rating: next }, ctx));
		return done.kind === "failed" ? done.error : undefined;
	});
	const trouble = (each: Trouble) => (each === "stuck" ? t("troubleStuck", run.tool) : t(kindText(each)));
	return (
		<li className={styles.run} data-health-run={run.trace}>
			<div className={styles.runLine}>
				<TranscriptEntryLink
					conversation={run.conversation as ConversationKey}
					entry={run.answerEntry as never}
					session={run.session}
				>
					{(href) => (
						<a className={styles.runLink} href={href}>
							<span className={styles.chat}>{run.chat}</span>
							<span className={styles.quiet}>{run.project || t("noProject")}</span>
						</a>
					)}
				</TranscriptEntryLink>
				<span className={styles.troubles}>{run.troubles.map(trouble).join(", ")}</span>
				<span className={styles.when}>{when(run.at)}</span>
				<span className={styles.amount}>{money(run.cost)}</span>
				<Thumbs of="run" state={rating} />
			</div>
			<Reasons state={rating} />
		</li>
	);
}
