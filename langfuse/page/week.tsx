// The week: right first time over the weeks, its runs day by day, the figures next to the week before, and what went wrong
// and what it cost by model and project.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages, TROUBLE_TEXTS } from "../messages.ts";
import { NO_CUTOFF, WEEK_MIN } from "../numbers.ts";
import { type Judge, type ListedRun, TROUBLES, type Trouble, type Week } from "../own.ts";
import { useNumbers } from "./data.ts";
import type { Moves, Told } from "./health.tsx";
import styles from "./page.module.css";
import { START } from "./route.ts";

export function WeekPage({
	told,
	judge,
	archived,
	route,
}: {
	readonly told: Told;
	readonly judge: Judge;
	readonly archived: number;
	readonly route: Moves;
}) {
	return (
		<>
			<div className={styles.board}>
				<Right judge={judge} route={route} told={told} />
				<Days days={told.days} />
			</div>
			<Figures before={told.before} week={told.week} />
			<div className={styles.board}>
				<Kinds route={route} runs={told.runs} />
				<Shares week={told.week} />
			</div>
			<Notes archived={archived} judge={judge} week={told.week} />
		</>
	);
}

function Panel({
	title,
	name,
	children,
}: {
	readonly title: string;
	readonly name: string;
	readonly children: ReactNode;
}) {
	return (
		<section className={styles.panel} data-health-panel={name}>
			<h3 className={styles.name}>{title}</h3>
			{children}
		</section>
	);
}

/** The main number: the share of answers he neither corrected nor asked about again. */
function Right({ told, judge, route }: { readonly told: Told; readonly judge: Judge; readonly route: Moves }) {
	const { t } = useMessages(messages);
	const { count, share } = useNumbers();
	const { week, before, change, line } = told;
	if (judge.cutoff === NO_CUTOFF)
		return (
			<Panel name="right" title={t("rightTitle")}>
				<div className={styles.noNumber} data-health-right="">
					{t("noNumber")}
				</div>
				<p className={styles.quiet}>
					{t(judge.cards > 0 ? "noNumberMarks" : judge.flagged.of === 0 ? "noNumberFew" : "noNumberJudge")}
				</p>
				{judge.cards === 0 ? null : (
					<Button data-health-go-mark="" onClick={() => route.go({ ...START, tab: "mark" })}>
						{t("cardsGo", count(judge.cards), judge.cards === 1)}
					</Button>
				)}
			</Panel>
		);
	const enough = week.right.of >= WEEK_MIN && before.right.of >= WEEK_MIN;
	return (
		<Panel name="right" title={t("rightTitle")}>
			<div className={styles.lead}>
				<div className={styles.number} data-health-right="">
					{week.right.of === 0 ? "–" : share(week.right.yes / week.right.of)}
				</div>
				<div>
					<p>{week.right.of === 0 ? t("noAnswers") : t("ofAnswers", count(week.right.of), week.right.of === 1)}</p>
					{week.right.of === 0 ? null : (
						<p className={styles.quiet} data-health-change={change}>
							{before.right.of === 0
								? t("fewer")
								: `${t("lastShare", share(before.right.yes / before.right.of), count(before.right.of))}: ${t(enough ? (change === "none" ? "noChange" : change) : "fewer")}`}
						</p>
					)}
				</div>
			</div>
			<Line line={line} />
		</Panel>
	);
}

const WIDE = 600;
const HIGH = 170;
const LEFT = 44;

/** Right first time over the weeks; a week without answers is a gap. */
function Line({ line }: { readonly line: Told["line"] }) {
	const { t } = useMessages(messages);
	const { share, day } = useNumbers();
	const points = line.flatMap(({ from, right }, i) =>
		right.of === 0
			? []
			: [
					{
						from,
						share: right.yes / right.of,
						x: LEFT + 6 + (i * (WIDE - LEFT - 14)) / Math.max(1, line.length - 1),
					},
				],
	);
	if (points.length < 2) return null;
	const low = Math.min(0.5, Math.floor(Math.min(...points.map((point) => point.share)) * 10) / 10);
	const y = (value: number) => 10 + ((1 - value) / (1 - low)) * (HIGH - 20);
	const last = points.at(-1)!;
	const path = points.map((point) => `${point.x} ${y(point.share)}`).join("L");
	return (
		<svg
			aria-label={t("line", points.map((point) => `${day(point.from)} ${share(point.share)}`).join(", "))}
			className={styles.line}
			data-health-line=""
			role="img"
			viewBox={`0 0 ${WIDE} ${HIGH}`}
		>
			{[1, (1 + low) / 2, low].map((value) => (
				<g key={value}>
					<path className={styles.rule} d={`M${LEFT} ${y(value)}H${WIDE}`} />
					<text className={styles.scale} dominantBaseline="middle" textAnchor="end" x={LEFT - 8} y={y(value)}>
						{share(value)}
					</text>
				</g>
			))}
			<path className={styles.under} d={`M${points[0]!.x} ${y(low)}L${path}L${last.x} ${y(low)}Z`} />
			<path className={styles.trend} d={`M${path}`} />
			<circle className={styles.dot} cx={last.x} cy={y(last.share)} r="4.5" />
		</svg>
	);
}

/** The runs of each day, those that went wrong at the foot of its bar. */
function Days({ days }: { readonly days: Told["days"] }) {
	const { t } = useMessages(messages);
	const { count, money, weekday, date, day } = useNumbers();
	const most = Math.max(1, ...days.map(({ runs }) => runs));
	const now = Date.now();
	const height = (n: number) => ({ blockSize: `${(n / most) * 100}%` });
	return (
		<Panel name="days" title={t("perDay")}>
			<ol className={styles.days}>
				{days.map(({ from, runs, wrong, cost }, i) => {
					const today = now >= from && now < (days[i + 1]?.from ?? from + 25 * 60 * 60 * 1000);
					return (
						<li
							aria-label={t("perDayOne", day(from), count(runs), runs === 1, count(wrong), money(cost))}
							data-health-day={runs}
							key={from}
						>
							<span className={styles.dayRuns}>{runs === 0 ? "" : count(runs)}</span>
							<span className={styles.bar}>
								<span className={styles.fine} style={height(runs - wrong)} />
								<span className={styles.bad} style={height(wrong)} />
							</span>
							<span className={styles.dayName} data-today={today ? "" : undefined}>
								{weekday(from)} <b>{date(from)}</b>
							</span>
							<span className={styles.dayCost}>{runs === 0 ? "" : money(cost)}</span>
						</li>
					);
				})}
			</ol>
			<p className={styles.key}>
				<span>
					<i className={styles.fine} />
					{t("fine")}
				</span>
				<span>
					<i className={styles.bad} />
					{t("wrong")}
				</span>
			</p>
		</Panel>
	);
}

function Figures({ week, before }: { readonly week: Week; readonly before: Week }) {
	const { t } = useMessages(messages);
	const { count, money, seconds, large, share } = useNumbers();
	const wait = (ms: number | null) => (ms === null ? "–" : t("seconds", seconds(ms)));
	const part = ({ yes, of }: Week["trouble"]) => (of === 0 ? "–" : t("share", count(yes), count(of)));
	const speed = (value: number) => (value === 0 ? "–" : count(value));
	const all: readonly (readonly [name: string, value: string, title: string, old: string, more: string])[] = [
		["undone", part(week.undone), t("undone"), part(before.undone), ""],
		["trouble", part(week.trouble), t("trouble"), part(before.trouble), ""],
		[
			"wait",
			wait(week.waitMs),
			t("waitTitle"),
			wait(before.waitMs),
			week.slowWaitMs === null ? "" : t("slowest", seconds(week.slowWaitMs)),
		],
		["speed", speed(week.speed), t("speedTitle"), speed(before.speed), ""],
		["cost", money(week.cost), t("costTitle"), money(before.cost), t("usual", money(week.usualCost))],
		[
			"tokens",
			large(week.tokens),
			t("tokensTitle"),
			large(before.tokens),
			week.tokens === 0 ? "" : t("cached", share(week.cachedTokens / week.tokens)),
		],
	];
	return (
		<dl className={styles.figures}>
			{all.map(([name, value, title, old, more]) => (
				<div data-health-figure={name} key={name}>
					<dt>{title}</dt>
					<dd className={styles.value}>{value}</dd>
					{old === "–" || before.runs === 0 ? null : <dd className={styles.quiet}>{t("before", old)}</dd>}
					{more === "" ? null : <dd className={styles.quiet}>{more}</dd>}
				</div>
			))}
		</dl>
	);
}

/** How often each trouble came; a press shows its runs. */
function Kinds({ runs, route }: { readonly runs: readonly ListedRun[]; readonly route: Moves }) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const kinds = countsOf(runs);
	const most = Math.max(1, ...kinds.map(([, n]) => n));
	return (
		<Panel name="kinds" title={t("byKind")}>
			{kinds.length === 0 ? <p className={styles.quiet}>{t("noWrongRuns")}</p> : null}
			<ul className={styles.kinds}>
				{kinds.map(([kind, n]) => (
					<li key={kind}>
						<button
							data-health-kind={kind}
							onClick={() => route.go({ ...route.value, tab: "wrong", kind })}
							type="button"
						>
							<span>{t(kindText(kind))}</span>
							<span className={styles.track}>
								<span className={styles.bad} style={{ inlineSize: `${(n / most) * 100}%` }} />
							</span>
							<span className={styles.amount}>{count(n)}</span>
						</button>
					</li>
				))}
			</ul>
		</Panel>
	);
}

/** The troubles of `runs` with how many have each, the most first. */
export const countsOf = (runs: readonly ListedRun[]): (readonly [Trouble, number])[] =>
	TROUBLES.map((kind) => [kind, runs.filter(({ troubles }) => troubles.includes(kind)).length] as const)
		.filter(([, n]) => n > 0)
		.sort(([, a], [, b]) => b - a);

export const kindText = (kind: Trouble) => (kind === "stuck" ? "troubleStuckAny" : TROUBLE_TEXTS[kind]);

function Shares({ week }: { readonly week: Week }) {
	const { t } = useMessages(messages);
	const { count, money, seconds } = useNumbers();
	return (
		<Panel name="shares" title={t("byModel")}>
			<Table
				costs={week.models.map(({ cost }) => cost)}
				heads={[t("model"), t("runs"), t("firstToken"), t("tokensSecond"), t("cost")]}
				name="models"
				rows={week.models.map(({ model, runs, waitMs, speed, cost }) => [
					model,
					count(runs),
					waitMs === null ? "–" : t("seconds", seconds(waitMs)),
					speed === 0 ? "–" : count(speed),
					money(cost),
				])}
			/>
			<h3 className={styles.name}>{t("byProject")}</h3>
			<Table
				costs={week.projects.map(({ cost }) => cost)}
				heads={[t("project"), t("runs"), t("cost")]}
				name="projects"
				rows={week.projects.map(({ project, runs, cost }) => [project || t("noProject"), count(runs), money(cost)])}
			/>
		</Panel>
	);
}

/** A table whose rows have a bar for their part of the cost. */
function Table({
	name,
	heads,
	rows,
	costs,
}: {
	readonly name: string;
	readonly heads: readonly string[];
	readonly rows: readonly (readonly string[])[];
	readonly costs: readonly number[];
}) {
	const most = Math.max(0.01, ...costs);
	return (
		<table className={styles.table} data-health-table={name}>
			<thead>
				<tr>
					{heads.map((head) => (
						<th key={head} scope="col">
							{head}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map(([first, ...rest], row) => (
					<tr key={first}>
						<th scope="row">
							{first}
							<span className={styles.track}>
								<span className={styles.fine} style={{ inlineSize: `${(costs[row]! / most) * 100}%` }} />
							</span>
						</th>
						{rest.map((cell, i) => (
							<td key={heads[i + 1]}>{cell}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** What the numbers leave out, and how far the check can be trusted. */
function Notes({ week, judge, archived }: { readonly week: Week; readonly judge: Judge; readonly archived: number }) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const { flagged, found } = judge;
	return (
		<footer className={styles.notes}>
			{week.silent === 0 ? null : <p>{t("silent", count(week.silent), week.silent === 1)}</p>}
			{archived === 0 ? null : <p data-health-archived="">{t("archived", count(archived), archived === 1)}</p>}
			{flagged.of === 0 ? null : (
				<p data-health-judge="">
					{t("judgeRight", count(flagged.yes), count(flagged.of), count(found.yes), count(found.of))}
				</p>
			)}
		</footer>
	);
}
