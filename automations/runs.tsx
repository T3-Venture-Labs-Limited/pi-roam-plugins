// The runs as a list by day, the newest first: the log's, and one automation's own on its page.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, RowNote, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AutomationId, Day } from "./contract.ts";
import { type Mine, useLog, useMine } from "./data.ts";
import { Section } from "./fields.tsx";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import { RunRow, RunsPage, textOf } from "./run-row.tsx";
import { dateAt, dayText } from "./words.ts";

/** One day's runs under its name, the newest first. */
export function DayRuns({ day, named }: { readonly day: Day; readonly named: boolean }) {
	const { locale } = useMessages(messages);
	const say = useMessageText();
	return (
		<section>
			<h3 className={styles.logDay}>{textOf(dayText(day.date, dateAt(Date.now()), locale ?? "en"), say)}</h3>
			<ul className={styles.rows}>
				{[...day.runs].reverse().map((run) => (
					<RunRow key={`${run.automation}/${run.run}`} named={named} run={run} />
				))}
			</ul>
		</section>
	);
}

/** An automation's own runs, on its page. */
export function Runs({ automation }: { readonly automation: AutomationId }) {
	const { t } = useMessages(messages);
	const mine = useMine();
	return (
		<Section title={t("runs")}>
			{mine.kind === "ready" ? (
				<RunsPage mine={mine.held}>
					<OwnRuns automation={automation} mine={mine.held} />
				</RunsPage>
			) : null}
		</Section>
	);
}

function OwnRuns({ automation, mine }: { readonly automation: AutomationId; readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const [parts, setParts] = useState(1);
	const { value, failed } = useLog(mine, { automation, ignored: true }, parts);
	if (failed) return <ErrorLine text={t("cantAsk")} />;
	if (value === undefined) return null;
	if (value.days.length === 0) return <RowNote>{t("noRuns")}</RowNote>;
	return (
		<div className={styles.own} data-automation-runs="">
			{value.days.map((day) => (
				<DayRuns day={day} key={day.date} named={false} />
			))}
			{value.next === "" ? null : (
				<Button hierarchy="tertiary" onClick={() => setParts(parts + 1)}>
					{t("more")}
				</Button>
			)}
		</div>
	);
}
