// The Pi's switches thing in Settings: the pause of every automation. The import is the app's.

import {
	ErrorLine,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { SwitchesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads. */
export const SWITCHES_READ = ["paused"] as const;

/** The pause (see the file's head). */
export function SwitchesSettings({ held, readOnly }: ThingSettingsProps<typeof SwitchesKind, typeof SWITCHES_READ>) {
	const { t } = useMessages(messages);
	const pause = readOnly ? undefined : held.can.pause;
	const action = useAction(held);
	return (
		<>
			<RowNote>{t("pauseAllHint")}</RowNote>
			<RowList>
				<SwitchRow
					checked={held.data.paused}
					disabled={action.pending}
					label={t("pauseAll")}
					{...(pause === undefined
						? {}
						: { onChange: (paused) => void action.run((ctx) => pause.pauseAll({ paused }, ctx)) })}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
