// The calendar's tab: a week as seven lists or a month as boxes, past runs and times to come in the order of their
// times, a line at the time it is now. On a narrow page the days are a strip to choose from, the chosen one a list.
// The days are drawn at once; what is in them comes with the server's answer.

import { Button, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	MoreHorizIcon,
	RowNote,
	useLinks,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode } from "react";
import type { AutomationId, Day, LogRow, Many, Outcome, Planned } from "./contract.ts";
import { type Mine, useDays } from "./data.ts";
import { OftenIcon } from "./icons.tsx";
import { ManyRow, markOf, useManyText } from "./log.tsx";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import type { Moves } from "./page.tsx";
import type { Place } from "./route.ts";
import { lateOf, Mark, RunPress, RunRow, StartedBy, textOf, useShared } from "./run-row.tsx";
import { clockText, dateAt, daysOn, dayText, midnight, oftenText, outcomeText, whenText } from "./words.ts";

type At = Extract<Place, { tab: "calendar" }>;

/** The Monday of `date`'s week. */
const mondayOf = (date: string): string => daysOn(date, -((midnight(date).getDay() + 6) % 7));

/** The days a period shows: its first, and how many (a month in whole weeks). */
function periodOf(view: At["view"], date: string): { readonly from: string; readonly count: number } {
	if (view === "week") return { from: mondayOf(date), count: 7 };
	const from = mondayOf(`${date.slice(0, 7)}-01`);
	const last = midnight(date);
	const end = dateAt(new Date(last.getFullYear(), last.getMonth() + 1, 0).getTime());
	let count = 7;
	while (daysOn(from, count - 1) < end) count += 7;
	return { from, count };
}

/** `date` a period further by `by`. */
function moved(view: At["view"], date: string, by: number): string {
	if (view === "week") return daysOn(date, 7 * by);
	const day = midnight(date);
	return dateAt(new Date(day.getFullYear(), day.getMonth() + by, 1).getTime());
}

/** What a period is called: `21 – 27 December 2026`. */
function periodText(view: At["view"], date: string, language: string, narrow: boolean): string {
	if (view === "month")
		return new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(midnight(date));
	const from = midnight(mondayOf(date));
	const to = midnight(mondayOf(date), 6);
	return new Intl.DateTimeFormat(language, {
		day: "numeric",
		month: narrow ? "short" : "long",
		...(narrow ? {} : { year: "numeric" }),
	}).formatRange(from, to);
}

/** The calendar (see the file's head). */
export function Calendar({
	mine,
	place,
	route,
	now,
	narrow,
}: {
	readonly mine: Mine;
	readonly place: At;
	readonly route: Moves;
	readonly now: number;
	readonly narrow: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const language = locale ?? "en";
	const today = dateAt(now);
	const date = place.date ?? today;
	const { view } = place;
	const { from, count } = periodOf(view, date);
	const { value, failed } = useDays(mine, from, count);
	const byDate = new Map(value?.days.map((day) => [day.date, day]));
	const days = Array.from({ length: count }, (_, add): Day => {
		const each = daysOn(from, add);
		return byDate.get(each) ?? { date: each, runs: [], planned: [], many: [] };
	});
	const show = (next: Omit<At, "tab">) =>
		route.replace({ tab: "calendar", view: next.view, date: next.date === today ? undefined : next.date });
	const step = (by: number) => show({ view, date: moved(view, date, by) });
	const month = date.slice(0, 7);
	const shared = { days, today, now, mine, route, language };
	const last = days.at(-1)!.date;
	const early = value !== undefined && midnight(from).getTime() < value.from;
	const far = value !== undefined && midnight(last, 1).getTime() > value.until;
	return (
		<>
			<div className={styles.tools}>
				<span className={styles.steps}>
					<IconButton
						aria-label={t(view === "week" ? "weekBefore" : "monthBefore")}
						hierarchy="tertiary"
						onClick={() => step(-1)}
					>
						<ChevronLeftIcon />
					</IconButton>
					<IconButton
						aria-label={t(view === "week" ? "weekAfter" : "monthAfter")}
						hierarchy="tertiary"
						onClick={() => step(1)}
					>
						<ChevronRightIcon />
					</IconButton>
				</span>
				<h2 aria-live="polite" className={styles.period} data-automations-period="">
					{periodText(view, date, language, narrow)}
				</h2>
				<Button
					data-automations-today=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => show({ view, date: today })}
				>
					{t("today")}
				</Button>
				<span className={styles.toolsEnd}>
					<SegmentedControl.Root
						aria-label={t("shows")}
						density="compact"
						onValueChange={([next]) => next !== undefined && show({ view: next as At["view"], date })}
						value={[view]}
					>
						<SegmentedControl.Item value="week">{t("week")}</SegmentedControl.Item>
						<SegmentedControl.Item value="month">{t("month")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				</span>
			</div>
			{failed ? <ErrorLine text={t("cantAsk")} /> : null}
			{early ? <RowNote>{t("keptFrom")}</RowNote> : null}
			{far ? <RowNote>{t("plannedUntil")}</RowNote> : null}
			<div className={styles.scroll} data-automations-calendar={value === undefined ? "loading" : view}>
				{narrow ? (
					<Strip
						{...shared}
						chosen={date}
						month={view === "month" ? month : undefined}
						onDay={(day) => show({ view, date: day })}
					/>
				) : view === "week" ? (
					<Week {...shared} />
				) : (
					<Month
						{...shared}
						month={month}
						onDay={(day) => route.go({ tab: "calendar", view: "week", date: day === today ? undefined : day })}
					/>
				)}
			</div>
		</>
	);
}

type Shown = {
	readonly days: readonly Day[];
	readonly today: string;
	readonly now: number;
	readonly mine: Mine;
	readonly route: Moves;
	readonly language: string;
};

/** A run or a time to come, in one order. */
type Item = { readonly at: number; readonly key: string; readonly run?: LogRow; readonly planned?: Planned };

/** A day's single runs and planned times by time: what ran first where both have one. */
function itemsOf(day: Day): Item[] {
	return [
		...day.runs.map((run) => ({ at: run.at, key: `${run.automation}/${run.run}`, run })),
		...day.planned.map((planned) => ({ at: planned.at, key: `${planned.automation}@${planned.at}`, planned })),
	].sort((one, other) => one.at - other.at);
}

const weekday = (date: string, language: string) =>
	new Intl.DateTimeFormat(language, { weekday: "short" }).format(midnight(date));

/** A day's number, today's filled. */
function DayNumber({ date, today }: { readonly date: string; readonly today: string }) {
	return (
		<span className={styles.dayNumber} data-today={date === today ? "" : undefined}>
			{Number(date.slice(8))}
		</span>
	);
}

function Week({ days, today, now, route, language }: Shown) {
	const say = useMessageText();
	return (
		<div className={styles.week}>
			{days.map((day) => {
				const items = itemsOf(day);
				const line = <NowLine key="now" language={language} now={now} />;
				const next = day.date === today ? items.findIndex((item) => item.at > now) : undefined;
				return (
					<section
						aria-label={textOf(dayText(day.date, today, language), say)}
						className={styles.day}
						data-automations-day={day.date}
						key={day.date}
					>
						<div className={styles.dayHead}>
							{weekday(day.date, language)}
							<DayNumber date={day.date} today={today} />
						</div>
						{day.many.map((many) => (
							<ManyCard date={day.date} key={many.automation} line={many} route={route} today={today} />
						))}
						{items.map((item, i) => (
							<Fragment key={item.key}>
								{i === next ? line : null}
								<Card item={item} language={language} />
							</Fragment>
						))}
						{next === -1 ? line : null}
					</section>
				);
			})}
		</div>
	);
}

function NowLine({ now, language }: { readonly now: number; readonly language: string }) {
	const { t } = useMessages(messages);
	const time = clockText(now, language);
	return (
		<div className={styles.now} data-automations-now="">
			<span aria-hidden="true">{time}</span>
			<span className={styles.hidden}>{t("nowIs", time)}</span>
		</div>
	);
}

/** What a press on an item does: a run's own, or for a time to come a word about it. */
function ItemPress({
	item: { run, planned },
	className,
	title,
	children,
}: {
	readonly item: Item;
	readonly className: string | undefined;
	readonly title?: string | undefined;
	readonly children: ReactNode;
}) {
	const { peek } = useShared();
	if (run !== undefined)
		return (
			<RunPress className={className} run={run} title={title}>
				{children}
			</RunPress>
		);
	return (
		<button
			className={className}
			data-automation-run="planned"
			onClick={(event) => peek(planned!, event.currentTarget)}
			title={title}
			type="button"
		>
			{children}
		</button>
	);
}

/** An item's automation, its state, and a line for the pointer. */
function useItem({ run, planned }: Item) {
	const say = useMessageText();
	const { t, locale } = useMessages(messages);
	const { named } = useShared();
	const name = named.get((run ?? planned)!.automation)?.name ?? "";
	const outcome: Outcome | "planned" = run?.outcome ?? "planned";
	const word = outcome === "planned" ? t("outPlanned") : say(outcomeText(outcome));
	const due = run === undefined ? undefined : lateOf(run);
	const late = due === undefined ? undefined : t("plannedFor", clockText(due, locale ?? "en"));
	return { name, outcome, late, title: [name, word, late, run?.line || run?.error].filter(Boolean).join(" · ") };
}

function Card({ item, language }: { readonly item: Item; readonly language: string }) {
	const { name, outcome, late, title } = useItem(item);
	return (
		<ItemPress className={styles.card} item={item} title={title}>
			<span className={styles.cardTime}>
				{clockText(item.at, language)}
				{item.run === undefined || (item.run.source === "schedule" && !item.run.byHand) ? null : (
					<StartedBy run={item.run} />
				)}
			</span>
			{outcome === "planned" ? <span className={styles.hidden}>{title}</span> : <Mark outcome={outcome} />}
			<span className={styles.cardName}>{name}</span>
			{late === undefined ? null : <span className={styles.cardCount}>{late}</span>}
		</ItemPress>
	);
}

/** Where a line for many leads: what ran, in the log; a day with nothing yet, the automation. */
function useManyPress(line: Many, date: string, route: Moves) {
	const links = useLinks();
	const { named } = useShared();
	const row = named.get(line.automation);
	const ran = line.done + line.failed + line.running + line.skipped + line.other > 0;
	return {
		row,
		press: () => {
			if (ran) route.go({ tab: "runs", filter: { automation: line.automation as AutomationId, date } });
			else if (row !== undefined) links.open({ kind: "thing", workspace: row.workspace, thing: row.automation });
		},
	};
}

type ManyProps = { readonly line: Many; readonly date: string; readonly today: string; readonly route: Moves };

/** An automation with many runs on a day, as one card of it. */
function ManyCard({ line, date, today, route }: ManyProps) {
	const say = useMessageText();
	const text = useManyText();
	const { row, press } = useManyPress(line, date, route);
	const mark = markOf(line);
	return (
		<button
			className={styles.card}
			data-automation-run={mark === "failed" ? "done" : mark}
			data-automations-many={line.automation}
			onClick={press}
			type="button"
		>
			<span className={styles.cardTime}>
				<span className={styles.by}>
					<OftenIcon />
				</span>
				<span className={styles.often}>{say(oftenText(row?.source))}</span>
			</span>
			{mark === "planned" ? <span /> : <Mark outcome={mark} />}
			<span className={styles.cardName}>{row?.name}</span>
			<span className={styles.cardCount}>{text(line, date === today)}</span>
		</button>
	);
}

/** How many lines a day of the month has. */
const LINES = 4;

function Month({
	days,
	today,
	month,
	language,
	route,
	onDay,
}: Shown & { readonly month: string; readonly onDay: (date: string) => void }) {
	const { t } = useMessages(messages);
	const say = useMessageText();
	return (
		<div className={styles.month}>
			{days.slice(0, 7).map((day) => (
				<span className={styles.monthHead} key={day.date}>
					{weekday(day.date, language)}
				</span>
			))}
			{days.map((day) => {
				const items = itemsOf(day);
				const total = items.length + day.many.length;
				const room = total > LINES ? LINES - 1 : LINES;
				// What went wrong is never behind "more"; a line for many comes next, then the day in its order.
				const rank = (item: Item) => (item.run?.outcome === "failed" ? 0 : 1);
				const many = day.many.slice(0, room);
				const failed = items.filter((item) => rank(item) === 0);
				const free = Math.max(room - many.length, failed.length);
				const kept = new Set([...items].sort((one, other) => rank(one) - rank(other)).slice(0, free));
				const left = total - many.length - kept.size;
				return (
					<div
						className={styles.box}
						data-automations-day={day.date}
						data-out={day.date.startsWith(month) ? undefined : ""}
						key={day.date}
					>
						<button
							aria-label={textOf(dayText(day.date, today, language), say)}
							className={styles.boxDay}
							onClick={() => onDay(day.date)}
							type="button"
						>
							<DayNumber date={day.date} today={today} />
						</button>
						{many.map((line) => (
							<ManyLine date={day.date} key={line.automation} line={line} route={route} today={today} />
						))}
						{items
							.filter((item) => kept.has(item))
							.map((item) => (
								<Line item={item} key={item.key} language={language} />
							))}
						{left > 0 ? (
							<button
								className={styles.item}
								data-automations-left={left}
								onClick={() => onDay(day.date)}
								type="button"
							>
								{t("moreOfDay", left)}
							</button>
						) : null}
					</div>
				);
			})}
		</div>
	);
}

/** A small mark for a line of the month: a full dot is done, an empty one to come, the others their own mark. */
function Dot({ outcome }: { readonly outcome: Outcome | "planned" }) {
	const { t } = useMessages(messages);
	const say = useMessageText();
	if (outcome !== "done" && outcome !== "planned") return <Mark outcome={outcome} />;
	const name = outcome === "planned" ? t("outPlanned") : say(outcomeText(outcome));
	return <span aria-label={name} className={styles.dot} data-outcome={outcome} role="img" />;
}

function Line({ item, language }: { readonly item: Item; readonly language: string }) {
	const { name, outcome, title } = useItem(item);
	return (
		<ItemPress className={styles.item} item={item} title={title}>
			<Dot outcome={outcome} />
			<time>{clockText(item.at, language)}</time>
			<span>{name}</span>
		</ItemPress>
	);
}

function ManyLine({ line, date, today, route }: ManyProps) {
	const text = useManyText();
	const { row, press } = useManyPress(line, date, route);
	return (
		<button
			className={styles.item}
			data-automation-run={markOf(line)}
			data-automations-many={line.automation}
			onClick={press}
			title={`${row?.name}: ${text(line, date === today)}`}
			type="button"
		>
			<Dot outcome={markOf(line)} />
			<span className={styles.by}>
				<OftenIcon />
			</span>
			<span>{row?.name}</span>
		</button>
	);
}

/** The kinds of dots under a day of the strip, in their order. */
const DOTS = ["failed", "done", "planned"] as const;

/** Which dots a day has. */
function dotsOf(day: Day): readonly string[] {
	const outcomes = new Set<string>(day.runs.map((run) => run.outcome));
	for (const line of day.many) outcomes.add(markOf(line));
	if (day.planned.length > 0 || day.many.some((line) => line.planned > 0)) outcomes.add("planned");
	return DOTS.filter((each) => outcomes.has(each));
}

/** A narrow page: the period's days to choose from, and the chosen one as a list. */
function Strip({
	days,
	today,
	now,
	mine,
	language,
	chosen,
	month,
	onDay,
}: Shown & { readonly chosen: string; readonly month: string | undefined; readonly onDay: (date: string) => void }) {
	const { t } = useMessages(messages);
	const say = useMessageText();
	const day = days.find((each) => each.date === chosen) ?? days[0]!;
	const items = itemsOf(day);
	const next = day.date === today ? items.findIndex((item) => item.at > now) : undefined;
	const line = (
		<li key="now">
			<NowLine language={language} now={now} />
		</li>
	);
	return (
		<>
			<div className={styles.strip}>
				{days.slice(0, 7).map((each) => (
					<span className={styles.stripName} key={each.date}>
						{weekday(each.date, language)}
					</span>
				))}
				{days.map((each) => (
					<button
						aria-label={textOf(dayText(each.date, today, language), say)}
						aria-pressed={each.date === day.date}
						className={styles.stripDay}
						data-automations-day={each.date}
						data-out={month === undefined || each.date.startsWith(month) ? undefined : ""}
						key={each.date}
						onClick={() => onDay(each.date)}
						type="button"
					>
						<DayNumber date={each.date} today={today} />
						<span className={styles.dots}>
							{dotsOf(each).map((outcome) => (
								<i data-outcome={outcome} key={outcome} />
							))}
						</span>
					</button>
				))}
			</div>
			<h2 className={styles.logDay}>{textOf(dayText(day.date, today, language), say)}</h2>
			{items.length + day.many.length === 0 ? <RowNote>{t("nothingThatDay")}</RowNote> : null}
			<ul className={styles.rows} data-automations-chosen={day.date}>
				{day.many.map((many) => (
					<ManyRow date={day.date} filter={{}} key={many.automation} line={many} mine={mine} />
				))}
				{items.map((item, i) => (
					<Fragment key={item.key}>
						{i === next ? line : null}
						{item.run === undefined ? (
							<PlannedRow item={item} language={language} />
						) : (
							<RunRow named run={item.run} />
						)}
					</Fragment>
				))}
				{next === -1 ? line : null}
			</ul>
		</>
	);
}

/** A time to come, as a row. */
function PlannedRow({ item, language }: { readonly item: Item; readonly language: string }) {
	const say = useMessageText();
	const { named } = useShared();
	const row = named.get(item.planned!.automation);
	return (
		<li>
			<ItemPress className={styles.run} item={item}>
				<time>{clockText(item.at, language)}</time>
				<Mark outcome="planned" />
				<span className={styles.text}>
					<span className={styles.name}>{row?.name}</span>
					<span className={styles.line}>{row === undefined ? null : say(whenText(row.source, language))}</span>
				</span>
				<span className={styles.end} />
				<span className={styles.go}>
					<MoreHorizIcon />
				</span>
			</ItemPress>
		</li>
	);
}
