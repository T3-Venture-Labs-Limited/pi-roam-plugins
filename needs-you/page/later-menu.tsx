// Later: the three ways to put a conversation away for a while.

import { Button } from "@earendil-works/elanor-react";
import { HistoryIcon, Menu, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { SnoozeFor } from "../when.ts";

/** The Later button with its menu. */
export function LaterMenu({
	disabled,
	onPick,
}: {
	readonly disabled: boolean;
	readonly onPick: (until: SnoozeFor) => void;
}) {
	const { t } = useMessages(messages);
	const choices = [
		["3-hours", t("later3")],
		["tomorrow", t("laterTomorrow")],
		["monday", t("laterMonday")],
	] as const;
	return (
		<Menu.Root>
			<Menu.Trigger
				data-inbox-later=""
				disabled={disabled}
				render={<Button hierarchy="tertiary" iconStart={<HistoryIcon />} />}
			>
				{t("later")}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.Group>
							{choices.map(([until, label]) => (
								<Menu.Item data-inbox-until={until} key={until} onClick={() => onPick(until)}>
									{label}
								</Menu.Item>
							))}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
