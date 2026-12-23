// The Automations page's place in the coding app: a button in the rail's header, below Search.

import { ButtonLink } from "@earendil-works/elanor-react";
import { CalendarMonthIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";
import { START } from "./route.ts";
import { usePageHref } from "./where.ts";

function AutomationsButton() {
	const { t } = useMessages(messages);
	const href = usePageHref();
	return (
		<ButtonLink data-automations-rail="" hierarchy="tertiary" href={href(START)} iconStart={<CalendarMonthIcon />}>
			{t("app")}
		</ButtonLink>
	);
}

/** The rail's button. */
export const AUTOMATIONS_BUTTON: CodingRailSection = {
	slot: "header",
	part: automationsPlugin.id("open"),
	order: 5,
	component: AutomationsButton,
};

/** Marks the page's own row in the sidebar, which has the button already: `web.css` hides it. */
export function OwnRowMark() {
	return <span data-automations-own-row="" />;
}
