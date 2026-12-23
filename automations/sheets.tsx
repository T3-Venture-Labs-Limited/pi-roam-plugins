// The page's sheets: where a new automation lives, and the import of ohmydsh's schedules and triggers.

import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChoiceRow,
	ErrorLine,
	FolderOpenIcon,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	useAction,
	useMessages,
	useRolePlaces,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import { AutomationKind, type ImportedRow, SwitchesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { useSwitches } from "./where.ts";
import { atText } from "./words.ts";

const NOTHING = [] as const;

/** Where the new automation lives: the places its maker may make one in. */
export function PlaceSheet({
	onPick,
	onClose,
}: {
	readonly onPick: (place: WorkspaceId) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<SheetFrame onClose={onClose} title={t("choosePlace")}>
			<RowNote>{t("choosePlaceText")}</RowNote>
			<PlaceChoices onPick={onPick} />
		</SheetFrame>
	);
}

/** The places the person may make an automation in, Pi first. */
function PlaceChoices({ onPick }: { readonly onPick: (place: WorkspaceId) => void }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(PI_WORKSPACE, MAKES);
	return (
		<>
			{places.kind === "failed" ? <ErrorLine text={places.error} /> : null}
			{places.kind === "ready" && places.rows.length === 0 ? <RowNote>{t("noPlace")}</RowNote> : null}
			{places.kind === "ready" ? (
				<RowList>
					{places.rows.map((row) => (
						<ChoiceRow
							data={{ "data-automation-place": row.workspace }}
							Icon={FolderOpenIcon}
							key={row.workspace}
							name={row.path.length <= 1 ? t("everywhere") : row.name}
							onChoose={() => onPick(row.workspace)}
							{...(row.path.length <= 2
								? {}
								: {
										description: row.path
											.slice(1, -1)
											.map((each) => each.name)
											.join(" / "),
									})}
						/>
					))}
				</RowList>
			) : null}
		</>
	);
}

/** The places an automation may be made in that hold sessions of their own. */
const MAKES = { makes: AutomationKind, containers: true } as const;

/** The import of ohmydsh's schedules and triggers, and what it did. */
export function ImportSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const switches = useSwitches() ?? undefined;
	const hold = useThing(SwitchesKind, PI_WORKSPACE, switches, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [follow, setFollow] = useState(true);
	const [done, setDone] = useState<{ readonly found: boolean; readonly rows: readonly ImportedRow[] }>();
	const run = held?.can.import?.importOhmydsh;
	const made = done?.rows.filter((row) => row.outcome === "made").length ?? 0;
	const kept = done?.rows.filter((row) => row.outcome === "kept").length ?? 0;
	return (
		<SheetFrame onClose={onClose} title={t("importTitle")}>
			{done === undefined ? (
				<>
					<RowNote>{t("importText")}</RowNote>
					<RowList>
						<SwitchRow
							checked={follow}
							data={{ "data-automations-import-follow": follow ? "on" : "off" }}
							description={t("importFollowHint")}
							disabled={action.pending}
							label={t("importFollow")}
							onChange={setFollow}
						/>
					</RowList>
					{run === undefined || action.pending ? null : (
						<PlaceChoices
							onPick={(workspace) =>
								void action.run(async (ctx) => setDone(await run({ workspace, follow }, ctx)))
							}
						/>
					)}
					{action.pending ? <RowNote>{t("importing")}</RowNote> : null}
				</>
			) : !done.found ? (
				<RowNote>{t("importNone")}</RowNote>
			) : (
				<>
					<RowNote data={{ "data-automations-imported": String(made) }}>{t("importDone", made, kept)}</RowNote>
					<ul className={styles.imported}>
						{done.rows.map((row) => (
							<Imported key={row.automation ?? row.name} row={row} />
						))}
					</ul>
				</>
			)}
			<ErrorLine text={action.error} />
		</SheetFrame>
	);
}

const OUTCOMES = { made: "importMade", kept: "importKept", "left-out": "importLeftOut" } as const;

/** What the import did with one entry. */
function Imported({ row }: { readonly row: ImportedRow }) {
	const { t, locale } = useMessages(messages);
	const next = row.nextAt > 0 ? ` · ${t("wouldRun", atText(row.nextAt, locale ?? "en", row.timeZone))}` : "";
	return (
		<li data-automations-imported-row={row.outcome}>
			<div className={styles.importedName}>{row.name}</div>
			<p className={styles.quiet}>{`${t(OUTCOMES[row.outcome])}${next}`}</p>
			{row.notes.map((note) => (
				<p className={styles.quiet} key={note}>
					{note}
				</p>
			))}
		</li>
	);
}
