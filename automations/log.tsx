// The log's tab: every run, by day, the newest first, with its filters. An automation with many runs a day is one line of
// it, opened in place.

import { Button, Dropdown } from "@earendil-works/elanor-react";
import {
	CloseSmallIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	RowNote,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AutomationId, Day, LogFilter, Many } from "./contract.ts";
import { type Mine, useLog } from "./data.ts";
import { OftenIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import type { Moves } from "./page.tsx";
import { Mark, RunRow, textOf, useShared } from "./run-row.tsx";
import { dateAt, dayText, whenText } from "./words.ts";

/** The log (see the file's head). */
export function Log({
	mine,
	filter,
	route,
}: {
	readonly mine: Mine;
	readonly filter: LogFilter;
	readonly route: Moves;
}) {
	const { t, locale } = useMessages(messages);
	const say = useMessageText();
	const key = JSON.stringify(filter);
	const [shown, setShown] = useParts(key);
	const { value, failed } = useLog(mine, filter, shown);
	const set = (change: LogFilter) => route.replace({ tab: "runs", filter: { ...filter, ...change } });
	const states = [
		{ outcome: undefined, name: t("tabAll") },
		{ outcome: "failed", name: `${t("outFailed")} ${value?.failed ?? ""}` },
		{ outcome: "skipped", name: `${t("didntRun")} ${value?.skipped ?? ""}` },
	] as const;
	return (
		<>
			<div className={styles.tools}>
				<fieldset aria-label={t("filterState")} className={styles.chips}>
					{states.map(({ outcome, name }) => (
						<button
							aria-pressed={filter.outcome === outcome}
							className={styles.chip}
							data-automations-filter={outcome ?? "all"}
							key={outcome ?? "all"}
							onClick={() => set({ outcome })}
							type="button"
						>
							{name.trim()}
						</button>
					))}
					{filter.date === undefined ? null : (
						<button
							aria-label={t("allDays")}
							aria-pressed
							className={styles.chip}
							data-automations-filter="date"
							onClick={() => set({ date: undefined })}
							type="button"
						>
							{textOf(dayText(filter.date, dateAt(Date.now()), locale ?? "en"), say)}
							<CloseSmallIcon />
						</button>
					)}
				</fieldset>
				<span className={styles.toolsEnd}>
					<Pick
						label={t("filterAutomation")}
						onPick={(automation) => set({ automation: automation as AutomationId | undefined })}
						options={mine.data.list.map((row) => ({ value: row.automation, label: row.name }))}
						value={filter.automation}
						whole={t("everyAutomation")}
					/>
					<Pick
						label={t("filterFrom")}
						onPick={(from) => set({ from: from as LogFilter["from"] })}
						options={FROM.map(({ value, text }) => ({ value, label: t(text) }))}
						value={filter.from}
						whole={t("startedAny")}
					/>
				</span>
			</div>
			<div className={styles.scroll} data-automations-log={value === undefined ? "loading" : value.days.length}>
				{failed ? <ErrorLine text={t("cantAsk")} /> : null}
				{value !== undefined && value.days.length === 0 ? (
					<RowNote>{t(key === "{}" ? "noRunsAtAll" : "noSuchRuns")}</RowNote>
				) : null}
				{value?.days.map((day) => (
					<LogDay day={day} filter={filter} key={day.date} mine={mine} />
				))}
				{value === undefined || value.next === "" ? null : (
					<Button data-automations-more="" hierarchy="tertiary" onClick={() => setShown(shown + 1)}>
						{t("more")}
					</Button>
				)}
			</div>
		</>
	);
}

const FROM = [
	{ value: "schedule", text: "startedSchedule" },
	{ value: "webhook", text: "startedWebhook" },
	{ value: "file", text: "startedFile" },
	{ value: "hand", text: "startedHand" },
] as const;

/** How many parts of each log were shown, for the page's life: Back finds the same rows. */
const partsOf = new Map<string, number>();

function useParts(key: string): readonly [number, (count: number) => void] {
	const [, setCount] = useState(0);
	return [
		partsOf.get(key) ?? 1,
		(count) => {
			partsOf.set(key, count);
			setCount(count);
		},
	];
}

/** A day of the log. */
function LogDay({ day, filter, mine }: { readonly day: Day; readonly filter: LogFilter; readonly mine: Mine }) {
	const { locale } = useMessages(messages);
	const say = useMessageText();
	return (
		<section data-automations-day={day.date}>
			<h2 className={styles.logDay}>{textOf(dayText(day.date, dateAt(Date.now()), locale ?? "en"), say)}</h2>
			<ul className={styles.rows}>
				{[...day.runs].reverse().map((run) => (
					<RunRow key={`${run.automation}/${run.run}`} named run={run} />
				))}
				{day.many.map((line) => (
					<ManyRow date={day.date} filter={filter} key={line.automation} line={line} mine={mine} />
				))}
			</ul>
		</section>
	);
}

/** How many of a line for many ended how, in words; `today`: what is planned is still to come. */
export function useManyText(): (line: Many, today: boolean) => string {
	const { t } = useMessages(messages);
	return (line, today) =>
		[
			line.done > 0 ? t("manyDone", line.done) : "",
			line.failed > 0 ? t("manyFailed", line.failed) : "",
			line.running > 0 ? t("manyRunning", line.running) : "",
			line.skipped > 0 ? t("manySkipped", line.skipped) : "",
			line.other > 0 ? t("manyOther", line.other) : "",
			line.planned > 0 ? t(today ? "manyToCome" : "manyPlanned", line.planned) : "",
		]
			.filter((each) => each !== "")
			.join(", ");
}

/** How a line for many went, as one mark. */
export const markOf = (line: Many) =>
	line.failed > 0
		? "failed"
		: line.done > 0
			? "done"
			: line.running > 0
				? "running"
				: line.skipped > 0
					? "skipped"
					: line.other > 0
						? "started"
						: "planned";

/** An automation's many runs of a day as one row; a press shows them under it. */
export function ManyRow({
	line,
	date,
	filter,
	mine,
}: {
	readonly line: Many;
	readonly date: string;
	readonly filter: LogFilter;
	readonly mine: Mine;
}) {
	const { locale } = useMessages(messages);
	const say = useMessageText();
	const text = useManyText();
	const { named } = useShared();
	const [open, setOpen] = useState(false);
	const row = named.get(line.automation);
	const today = date === dateAt(Date.now());
	return (
		<>
			<li data-scroll-anchor={`${date}/${line.automation}`}>
				<button
					aria-expanded={open}
					className={styles.run}
					data-automations-many={line.automation}
					onClick={() => setOpen(!open)}
					type="button"
				>
					<time />
					<Mark outcome={markOf(line)} />
					<span className={styles.text}>
						<span className={styles.name}>{row?.name}</span>
						<span className={styles.line}>
							{[row === undefined ? "" : say(whenText(row.source, locale ?? "en")), text(line, today)]
								.filter(Boolean)
								.join(" · ")}
						</span>
					</span>
					<span className={styles.end}>
						<span className={styles.by}>
							<OftenIcon />
						</span>
					</span>
					<span className={styles.go}>{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}</span>
				</button>
			</li>
			{open ? <ManyRuns filter={{ ...filter, automation: line.automation, date }} mine={mine} /> : null}
		</>
	);
}

/** The single runs of a line for many. */
function ManyRuns({ mine, filter }: { readonly mine: Mine; readonly filter: LogFilter }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(1);
	const { value, failed } = useLog(mine, filter, shown);
	if (failed)
		return (
			<li>
				<ErrorLine text={t("cantAsk")} />
			</li>
		);
	if (value === undefined) return null;
	return (
		<>
			{value.days
				.flatMap((day) => [...day.runs].reverse())
				.map((run) => (
					<RunRow inner key={run.run} named={false} run={run} />
				))}
			{value.next === "" ? null : (
				<li>
					<Button hierarchy="tertiary" onClick={() => setShown(shown + 1)}>
						{t("more")}
					</Button>
				</li>
			)}
		</>
	);
}

/** The value of a filter's first option, which filters nothing. */
const ANY = "";

/** One filter: a dropdown whose first option filters nothing. */
function Pick({
	label,
	whole,
	options,
	value = ANY,
	onPick,
}: {
	readonly label: string;
	readonly whole: string;
	readonly options: readonly { readonly value: string; readonly label: string }[];
	readonly value?: string | undefined;
	readonly onPick: (value: string | undefined) => void;
}) {
	const items = [{ value: ANY, label: whole }, ...options];
	return (
		<Dropdown.Root<string>
			items={items}
			onValueChange={(next) => onPick(next === ANY || next === null ? undefined : next)}
			value={value}
		>
			<Dropdown.Trigger aria-label={label} density="compact" variant="ghost">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner align="end">
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
