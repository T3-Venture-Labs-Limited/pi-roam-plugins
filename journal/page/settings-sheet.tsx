// The settings: the reminders, whether a chat reads his notes, and which model does.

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
import { OwnJournal, type Settings } from "../own.ts";
import styles from "./journal.module.css";

const INFO = ["info"] as const;
const SETTINGS_READ = ["settings", "trouble"] as const;

/** `9.05` as `09:05`; `undefined`: no time. */
export function timeOf(text: string): string | undefined {
	const found = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(text);
	const time = found === null ? "" : `${found[1]!.padStart(2, "0")}:${found[2]}`;
	return /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined;
}

export function SettingsSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnJournal, {}, SETTINGS_READ);
	return (
		<SheetFrame onClose={onClose} title={t("settings")}>
			{hold.kind === "ready" ? (
				<Choices held={hold.held} />
			) : hold.kind === "failed" ? (
				<ErrorLine text={hold.error} />
			) : (
				<Text>{t("loading")}</Text>
			)}
		</SheetFrame>
	);
}

function Model({
	pi,
	value,
	onChange,
}: {
	readonly pi: WorkspaceId;
	readonly value: Settings["model"];
	readonly onChange: (model: Settings["model"]) => void;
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

function Choices({ held }: { readonly held: Held<typeof OwnJournal, typeof SETTINGS_READ> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { settings, trouble } = held.data;
	const [morning, setMorning] = useState(settings.times.morning);
	const [evening, setEvening] = useState(settings.times.evening);
	const times = { morning: timeOf(morning), evening: timeOf(evening) };
	const wrong = times.morning === undefined || times.evening === undefined;
	const same = times.morning === settings.times.morning && times.evening === settings.times.evening;
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const here = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const choose = (change: Partial<Settings>) =>
		void action.run((ctx) => held.plain.choose({ ...settings, ...change }, ctx));
	return (
		<Stack align="stretch" data-journal-settings-sheet="" gap="medium">
			<div>
				<RowHeading>{t("settingsTimes")}</RowHeading>
				<div className={styles.times}>
					{(
						[
							["morning", morning, setMorning],
							["evening", evening, setEvening],
						] as const
					).map(([name, value, set]) => (
						<Field.Root invalid={times[name] === undefined} key={name}>
							<Field.Label>{t(name)}</Field.Label>
							<Input
								data-journal-time={name}
								inputMode="numeric"
								onValueChange={(next: string) => set(next)}
								value={value}
							/>
						</Field.Root>
					))}
					<Button
						data-journal-save-times=""
						disabled={wrong || same}
						hierarchy="secondary"
						onClick={() =>
							times.morning !== undefined &&
							times.evening !== undefined &&
							choose({ times: { morning: times.morning, evening: times.evening } })
						}
						pending={action.pending}
					>
						{t("save")}
					</Button>
				</div>
				<RowNote>{t(wrong ? "settingsTimesWrong" : "settingsTimesHint")}</RowNote>
				<RowList>
					<SwitchRow
						checked={settings.remind}
						data={{ "data-journal-remind": "" }}
						label={t("remind")}
						onChange={(remind) => choose({ remind })}
					/>
				</RowList>
			</div>
			<div>
				<RowList>
					<SwitchRow
						checked={settings.guide}
						data={{ "data-journal-guide": "" }}
						label={t("guide")}
						onChange={(guide) => choose({ guide })}
					/>
				</RowList>
				<RowNote>{t("guideNote")}</RowNote>
				{trouble.guide === "" || !settings.guide ? null : (
					<div data-journal-trouble="guide">
						<p className={styles.bad}>{t("guideTrouble", trouble.guide)}</p>
						<Button
							data-journal-try=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => void action.run((ctx) => held.plain.again({}, ctx))}
							pending={action.pending}
						>
							{t("tryAgain")}
						</Button>
					</div>
				)}
			</div>
			{settings.guide && here !== undefined ? (
				<div>
					<RowHeading>{t("model")}</RowHeading>
					<RowList data={{ "data-journal-model": "" }}>
						<Model onChange={(model) => choose({ model })} pi={here} value={settings.model} />
					</RowList>
					<RowNote>{t("modelNote")}</RowNote>
				</div>
			) : null}
			{trouble.lists === "" ? null : (
				<p className={styles.bad} data-journal-trouble="lists">
					{trouble.lists}
				</p>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
