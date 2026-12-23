// The Journal: Today, a check-in that goes a step at a time, and the Board. For the owner alone.

import { Button, IconButton, SegmentedControl, Tabs, Text } from "@earendil-works/elanor-react";
import { ErrorLine, SettingsIcon, useAction, useHeld, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { Slot } from "../note.ts";
import { OwnJournal, type Today } from "../own.ts";
import { BoardTab } from "./board.tsx";
import { CheckIn } from "./check-in.tsx";
import { TODAY_READ, useDayName, useOwner } from "./data.ts";
import styles from "./journal.module.css";
import type { JournalRoute } from "./route.ts";
import { SettingsSheet } from "./settings-sheet.tsx";
import { Leftover, useIsTyping } from "./typed.ts";

const SETTINGS = "settings";

/** The open tab, as the page host gives it. */
export type Route = {
	readonly value: JournalRoute;
	go(value: JournalRoute): void;
	replace(value: JournalRoute): void;
};

export function Journal({ route }: { readonly route: Route }) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const sheet = useSheet();
	if (owner === undefined) return <Text data-journal-refused="">{t("notYours")}</Text>;
	return (
		<div className={styles.page} data-journal={route.value}>
			<header className={styles.head}>
				<Tabs.Root onValueChange={(next) => route.replace(next as JournalRoute)} value={route.value}>
					<Tabs.List aria-label={t("title")}>
						<Tabs.Tab data-journal-tab="today" value="today">
							{t("tabToday")}
						</Tabs.Tab>
						<Tabs.Tab data-journal-tab="board" value="board">
							{t("tabBoard")}
						</Tabs.Tab>
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				<IconButton
					aria-label={t("settings")}
					data-journal-settings=""
					density="default"
					hierarchy="tertiary"
					onClick={() => sheet.open(SETTINGS)}
					title={t("settings")}
				>
					<SettingsIcon />
				</IconButton>
			</header>
			<div className={styles.body}>{route.value === "board" ? <BoardTab /> : <TodayTab />}</div>
			{sheet.isOpen(SETTINGS) ? <SettingsSheet onClose={sheet.close} /> : null}
		</div>
	);
}

function TodayTab() {
	const { t } = useMessages(messages);
	const dayName = useDayName();
	const hold = useHeld(OwnJournal, {}, TODAY_READ);
	/** The day and part that show, and whether he chose them himself: else they go by the clock. */
	const [shown, setShown] = useState<{ readonly day: string; readonly slot: Slot; readonly chosen: boolean }>();
	/** The earlier day he went on with, as last known: its last screen stays once it is finished. */
	const [earlier, setEarlier] = useState<Today>();
	const press = useAction();
	const typing = useIsTyping(shown?.day ?? "", shown?.slot ?? "morning");
	if (hold.kind === "unavailable") return <Text data-journal-refused="">{t("notYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading" || hold.held.data.today.day === "") return <Text>{t("loading")}</Text>;
	const { held } = hold;
	const { today, before } = held.data;
	const next = placeOf(shown, today, before, typing, earlier);
	if (next !== shown) setShown(next);
	if (before !== null && next.day === before.day && earlier !== before) setEarlier(before);
	if (next.day === today.day && earlier !== undefined) setEarlier(undefined);
	const { day, slot } = next;
	/** An earlier day's check-in stays until it is finished: past four at night it is still that day's. */
	const view = day === today.day ? today : before?.day === day ? before : (earlier ?? today);
	return (
		<div className={styles.today}>
			<div className={styles.day}>
				<span data-journal-day={view.day}>{dayName(view.day)}</span>
				<SegmentedControl.Root
					aria-label={t("which")}
					density="compact"
					onValueChange={([part]) =>
						part !== undefined && setShown({ day: view.day, slot: part as Slot, chosen: true })
					}
					value={[slot]}
				>
					{(["morning", "evening"] as const).map((each) => (
						<SegmentedControl.Item data-journal-slot={each} key={each} value={each}>
							{t(each)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			{today.problem === "" ? null : (
				<p className={styles.bad} data-journal-problem="" role="alert">
					{t("cantRead", today.problem)}
				</p>
			)}
			{view !== today ? null : before === null ? null : (
				<div className={styles.unfinished} data-journal-unfinished={before.day}>
					<p>{t("unfinished", t(before.slot).toLowerCase(), dayName(before.day))}</p>
					<div className={styles.options}>
						<Button
							data-journal-go-on=""
							density="compact"
							hierarchy="secondary"
							onClick={() => setShown({ day: before.day, slot: before.slot, chosen: true })}
						>
							{t("goOn")}
						</Button>
						<Button
							data-journal-leave=""
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								void press.run((ctx) => held.plain.leave({ day: before.day, slot: before.slot }, ctx))
							}
						>
							{t("leave")}
						</Button>
					</div>
				</div>
			)}
			{view === today ? null : (
				<p className={styles.quiet}>
					{t("stillThat")}{" "}
					<Button
						data-journal-to-today=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setShown({ day: today.day, slot: today.slot, chosen: false })}
					>
						{t("toToday")}
					</Button>
				</p>
			)}
			{LEFT_DAYS.flatMap((back) => {
				const left = dayBack(today.day, back);
				return (["morning", "evening"] as const)
					.filter((part) => left !== view.day || part !== slot)
					.map((part) => <Leftover day={left} held={held} key={`${left} ${part}`} slot={part} />);
			})}
			<CheckIn held={held} key={`${view.day} ${slot}`} slot={slot} today={view} />
		</div>
	);
}

/** How many days back something unsent in this browser is looked for. */
const LEFT_DAYS = [0, 1, 2, 3, 4, 5, 6, 7];

/** The day `back` days before `day`. */
const dayBack = (day: string, back: number): string =>
	new Date(Date.parse(`${day}T12:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);

type Place = { readonly day: string; readonly slot: Slot; readonly chosen: boolean };

/**
 * What shows now, from what showed: an earlier day while its check-in is unfinished; else today, by the clock unless he
 * chose the part himself or is in the middle of one.
 */
export function placeOf(
	shown: Place | undefined,
	today: Today,
	before: Today | null,
	typing: boolean,
	earlier: Today | undefined,
): Place {
	if (shown !== undefined && (shown.day === before?.day || shown.day === earlier?.day)) return shown;
	if (shown === undefined || shown.day !== today.day) return { day: today.day, slot: today.slot, chosen: false };
	const { typed, done } = today[shown.slot];
	const free = !shown.chosen && !typing && (typed === null || (done && typed.step === "done"));
	return free && shown.slot !== today.slot ? { ...shown, slot: today.slot } : shown;
}
