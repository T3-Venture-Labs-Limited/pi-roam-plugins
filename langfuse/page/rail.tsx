// Langfuse in the coding app's sidebar, for the owner alone: its button among the other pages'.

import { ButtonLink } from "@earendil-works/elanor-react";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { useOwner, usePage } from "./data.ts";
import { HealthIcon } from "./icon.tsx";

export function RailButton() {
	return useOwner() === undefined ? null : <Link />;
}

function Link() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePage();
	if (page === undefined) return null;
	return (
		<ButtonLink
			data-health-rail=""
			hierarchy="tertiary"
			href={links.href({ kind: "thing", workspace: page.parent, thing: page.row })}
			iconStart={<HealthIcon />}
		>
			{t("title")}
		</ButtonLink>
	);
}

/** Marks the page's own row in the sidebar, which has the button already: `rail.css` hides it. */
export function OwnRowMark() {
	return <span data-health-own-row="" />;
}
