// The list's tab: every automation, when it runs, how its last runs went, its switch; and what is over all of them, the
// pause and the import.

import { Button, Switch } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	BoltIcon,
	CalendarMonthIcon,
	ErrorLine,
	FolderOpenIcon,
	RowList,
	SwitchRow,
	useAction,
	useLinks,
	useMessages,
	useMessageText,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useComputerZone } from "./computer-zone.ts";
import { AutomationKind, type ListedAutomation, type Outcome, SwitchesKind } from "./contract.ts";
import { type Mine, useSummary } from "./data.ts";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import { NoAutomations } from "./page.tsx";
import { useSwitches } from "./where.ts";
import { atText, outcomeText, whenText, zoneOf } from "./words.ts";

/** The list (see the file's head). */
export function All({
	mine,
	now,
	onImport,
}: {
	readonly mine: Mine;
	readonly now: number;
	readonly onImport: () => void;
}) {
	const { value } = useSummary(mine, now);
	const recent = new Map(value?.recent.map((each) => [each.automation, each.outcomes]));
	const rows = sorted(mine.data.list);
	return (
		<div className={styles.scroll} data-automations-list={rows.length}>
			{rows.length === 0 ? (
				<NoAutomations />
			) : (
				<ul className={styles.rows}>
					{rows.map((row) => (
						<Row key={row.automation} outcomes={recent.get(row.automation) ?? NOTHING} row={row} />
					))}
				</ul>
			)}
			<Switches onImport={onImport} />
		</div>
	);
}

/** The next to run first, then those waiting for an event, then those off; by name among equals. */
function sorted(list: readonly ListedAutomation[]): ListedAutomation[] {
	const rank = (row: ListedAutomation) => (!row.enabled ? 2 : row.nextAt > 0 ? 0 : 1);
	return [...list].sort(
		(one, other) => rank(one) - rank(other) || one.nextAt - other.nextAt || one.name.localeCompare(other.name),
	);
}

const ICONS = { schedule: CalendarMonthIcon, webhook: BoltIcon, file: FolderOpenIcon, composio: BoltIcon } as const;

/** One automation: its name, when it runs, its last runs, its switch. */
function Row({ row, outcomes }: { readonly row: ListedAutomation; readonly outcomes: readonly Outcome[] }) {
	const { t, locale } = useMessages(messages);
	const links = useLinks();
	const say = useMessageText();
	const language = locale ?? "en";
	const zone = zoneOf(row.source, useComputerZone());
	const lines = [say(whenText(row.source, language))];
	if (row.enabled && row.nextAt > 0) lines.push(t("nextRun", atText(row.nextAt, language, zone)));
	else if (zone !== undefined && !(row.source.kind === "schedule" && row.source.times.kind === "once"))
		lines.push(zone);
	const Icon = ICONS[row.source.kind];
	return (
		<li>
			<div className={styles.auto} data-automation-row={row.automation}>
				<span className={styles.by}>
					<Icon />
				</span>
				<a
					className={styles.open}
					href={links.href({ kind: "thing", workspace: row.workspace, thing: row.automation })}
				>
					<span className={styles.name}>{row.name}</span>
					<span className={styles.line}>{lines.join(" · ")}</span>
				</a>
				<Bars outcomes={outcomes} />
				<RowSwitch row={row} />
			</div>
		</li>
	);
}

/** How many bars a row has. */
const BARS = 12;

/** An automation's last runs as bars, the newest at the end. */
function Bars({ outcomes }: { readonly outcomes: readonly Outcome[] }) {
	const { t } = useMessages(messages);
	const say = useMessageText();
	const count = (outcome: Outcome) => outcomes.filter((each) => each === outcome).length;
	const words = [...new Set(outcomes)].map(
		(outcome) => `${count(outcome)} ${say(outcomeText(outcome)).toLowerCase()}`,
	);
	const text = outcomes.length === 0 ? t("noRuns") : `${t("lastRuns", outcomes.length)}: ${words.join(", ")}`;
	return (
		<span aria-label={text} className={styles.bars} data-automation-bars={outcomes.join(" ")} role="img" title={text}>
			{Array.from({ length: BARS }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place.
				<i data-outcome={outcomes[i - BARS + outcomes.length] ?? "none"} key={i} />
			))}
		</span>
	);
}

const NOTHING = [] as const;

/** An automation's switch in the list: a press holds it, for the reader who may. */
function RowSwitch({ row }: { readonly row: ListedAutomation }) {
	const { t } = useMessages(messages);
	const hold = useThing(AutomationKind, row.workspace, row.mayEdit ? row.automation : undefined, NOTHING);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	return (
		<Switch.Root
			aria-label={t("switchLabel", row.name)}
			checked={row.enabled}
			className={styles.switch}
			data-automation-row-switch={row.enabled ? "on" : "off"}
			disabled={edit === undefined || action.pending}
			onCheckedChange={(on) => void action.run((ctx) => edit!.switchOn({ on }, ctx))}
			title={action.error}
		>
			<Switch.Thumb />
		</Switch.Root>
	);
}

const PAUSED = ["paused"] as const;

/** What is over every automation of the Pi, for those who may: the pause and the import. */
function Switches({ onImport }: { readonly onImport: () => void }) {
	const { t } = useMessages(messages);
	const hold = useThing(SwitchesKind, PI_WORKSPACE, useSwitches() ?? undefined, PAUSED);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const pause = held?.can.pause;
	if (held === undefined || pause === undefined) return null;
	return (
		<div className={styles.over}>
			<RowList>
				<SwitchRow
					checked={held.data.paused}
					data={{ "data-automations-pause": held.data.paused ? "on" : "off" }}
					description={t("pauseAllHint")}
					disabled={action.pending}
					label={t("pauseAll")}
					onChange={(paused) => void action.run((ctx) => pause.pauseAll({ paused }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			{held.can.import === undefined ? null : (
				<Button data-automations-import="" hierarchy="tertiary" onClick={onImport}>
					{t("importButton")}
				</Button>
			)}
		</div>
	);
}
