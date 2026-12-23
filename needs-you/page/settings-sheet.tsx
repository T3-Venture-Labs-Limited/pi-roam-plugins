// The settings: when it looks, where, what writes the drafts, and whether tasks go to Todoist by themselves.

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { messages } from "../messages.ts";
import { type NeedsSettings, OwnInbox } from "../own.ts";
import { placesOf, type Side } from "../sides.ts";
import { LESSONS_READ, Lessons } from "./lessons.tsx";
import { usePlaceName } from "./words.ts";

/** `11:00, 13:00` as times, sorted, each once; `undefined`: not times. */
export function timesOf(text: string): string[] | undefined {
	const parts = text
		.split(/[,;\s]+/)
		.filter((part) => part !== "")
		.map((part) => /^(\d{1,2})[:.](\d{2})$/.exec(part))
		.map((found) => (found === null ? "" : `${found[1]!.padStart(2, "0")}:${found[2]}`));
	if (parts.some((part) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(part))) return undefined;
	return [...new Set(parts)].sort();
}

const INFO = ["info"] as const;
const SETTINGS_READ = ["settings", "checks", ...LESSONS_READ] as const;

/** What writes the drafts, of the models a new chat of this Pi may use. */
export function Model({
	pi,
	value,
	onChange,
}: {
	readonly pi: WorkspaceId;
	readonly value: NeedsSettings["model"];
	readonly onChange: (model: NeedsSettings["model"]) => void;
}) {
	const models = useSessionModels(pi, "new");
	return (
		<ModelPicker
			models={models.kind === "ready" ? models.rows : undefined}
			onChange={onChange}
			onNone={() => onChange(null)}
			value={value}
			variant="rows"
		/>
	);
}

/** The sheet with the settings; each change applies at once, the times when he saves them. */
export function SettingsSheet({ side, onClose }: { readonly side: Side; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnInbox, { side }, SETTINGS_READ);
	return (
		<SheetFrame onClose={onClose} title={t("settings")}>
			{hold.kind === "ready" ? (
				<Choices held={hold.held} side={side} />
			) : hold.kind === "failed" ? (
				<ErrorLine text={hold.error} />
			) : (
				<Text>{t("loading")}</Text>
			)}
		</SheetFrame>
	);
}

function Choices({ held, side }: { readonly held: Held<typeof OwnInbox, typeof SETTINGS_READ>; readonly side: Side }) {
	const { t } = useMessages(messages);
	const placeName = usePlaceName();
	const action = useAction(held);
	const { settings, checks } = held.data;
	const skipped = checks.places.find(({ kind }) => kind === "skipped");
	const [times, setTimes] = useState(settings.times.join(", "));
	const read = timesOf(times);
	// Changed in another tab or by another press: the field follows what is saved.
	const saved = settings.times.join(", ");
	const [seen, setSeen] = useState(saved);
	if (seen !== saved) {
		setSeen(saved);
		setTimes(saved);
	}
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const here = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const choose = (change: Partial<NeedsSettings>) =>
		void action.run((ctx) => held.plain.choose({ ...settings, ...change }, ctx));
	return (
		<Stack align="stretch" data-inbox-settings-sheet="" gap="medium">
			<Lessons held={held} side={side} />
			<div>
				<RowHeading>{t("settingsPlaces")}</RowHeading>
				<RowList>
					{placesOf(side).map((place) => (
						<SwitchRow
							checked={!settings.off.includes(place)}
							data={{ "data-inbox-place": place }}
							key={place}
							label={placeName(place)}
							onChange={(on) =>
								choose({
									off: on ? settings.off.filter((each) => each !== place) : [...settings.off, place],
								})
							}
						/>
					))}
				</RowList>
				{skipped === undefined ? null : <RowNote>{t("placeSkipped", skipped.why)}</RowNote>}
			</div>
			<Text>{t("settingsBoth")}</Text>
			<Field.Root invalid={read === undefined}>
				<Field.Label>{t("settingsTimes")}</Field.Label>
				<Input data-inbox-times="" onValueChange={(next: string) => setTimes(next)} value={times} />
				<Field.Description>
					{t(
						read === undefined
							? "settingsTimesWrong"
							: read.length === 0
								? "settingsTimesNone"
								: "settingsTimesHint",
					)}
				</Field.Description>
			</Field.Root>
			<Stack align="start">
				<Button
					data-inbox-save-times=""
					disabled={read === undefined || read.join() === settings.times.join()}
					hierarchy="secondary"
					onClick={() => choose({ times: read ?? [] })}
					pending={action.pending}
				>
					{t("saveSettings")}
				</Button>
			</Stack>
			<div>
				<RowHeading>{t("settingsModel")}</RowHeading>
				<RowList data={{ "data-inbox-model": "" }}>
					{here === undefined ? null : (
						<Model onChange={(model) => choose({ model })} pi={here} value={settings.model} />
					)}
				</RowList>
				<RowNote>{t("settingsModelNote")}</RowNote>
			</div>
			<div>
				<RowList>
					<SwitchRow
						checked={settings.autoTasks}
						data={{ "data-inbox-auto-tasks": "" }}
						label={t("settingsTasks")}
						onChange={(autoTasks) => choose({ autoTasks })}
					/>
				</RowList>
				<Text>{t("settingsTasksNote")}</Text>
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
