// The settings of a Content page: whether and when ideas come, and what writes them. Each change applies at once, the
// time when he saves it.

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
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
import { useState } from "react";
import { type ContentSettings, OwnContent } from "../../content/own.ts";
import { messages } from "../../messages.ts";
import type { Side } from "../../sides.ts";
import { Model, timesOf } from "../settings-sheet.tsx";

const INFO = ["info"] as const;
const READ = ["settings"] as const;

export function ContentSheet({ side, onClose }: { readonly side: Side; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnContent, { side }, READ);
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

function Choices({ held }: { readonly held: Held<typeof OwnContent, typeof READ> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { settings } = held.data;
	const [time, setTime] = useState(settings.time);
	const [seen, setSeen] = useState(settings.time);
	// Changed in another tab: the field follows what is saved.
	if (seen !== settings.time) {
		setSeen(settings.time);
		setTime(settings.time);
	}
	const read = timesOf(time);
	const good = read?.length === 1 ? read[0] : undefined;
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const here = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const choose = (change: Partial<ContentSettings>) =>
		void action.run((ctx) => held.plain.choose({ ...settings, ...change }, ctx));
	return (
		<Stack align="stretch" data-content-sheet="" gap="medium">
			<RowList>
				<SwitchRow
					checked={settings.on}
					data={{ "data-content-on": "" }}
					label={t("settingsIdeasOn")}
					onChange={(on) => choose({ on })}
				/>
				<SwitchRow
					checked={settings.weekdays}
					data={{ "data-content-weekdays": "" }}
					label={t("settingsWeekdays")}
					onChange={(weekdays) => choose({ weekdays })}
				/>
			</RowList>
			<Field.Root invalid={good === undefined}>
				<Field.Label>{t("settingsIdeasTime")}</Field.Label>
				<Input data-content-time="" onValueChange={(next: string) => setTime(next)} value={time} />
				<Field.Description>{t(good === undefined ? "settingsTimesWrong" : "settingsTimesHint")}</Field.Description>
			</Field.Root>
			<Stack align="start">
				<Button
					data-content-save-time=""
					disabled={good === undefined || good === settings.time}
					hierarchy="secondary"
					onClick={() => choose({ time: good! })}
					pending={action.pending}
				>
					{t("saveSettings")}
				</Button>
			</Stack>
			<div>
				<RowHeading>{t("settingsIdeasModel")}</RowHeading>
				<RowList>
					{here === undefined ? null : (
						<Model onChange={(model) => choose({ model })} pi={here} value={settings.model} />
					)}
				</RowList>
				<RowNote>{t("settingsModelNote")}</RowNote>
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
