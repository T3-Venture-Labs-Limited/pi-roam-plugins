// Memory in the coding app's sidebar, for the owner alone: its button, with the number of things that wait for his answer.

import { ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { NeurologyIcon, useHeld, useLinks, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import { Pages } from "../contract.ts";
import { messages } from "../messages.ts";
import { OwnMemory } from "../own.ts";
import styles from "./memory.module.css";
import { useOwner } from "./memory.tsx";

const COUNT_READ = ["waiting"] as const;

export function MemoryButton() {
	return useOwner() ? <Link /> : null;
}

function Link() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const found = useSelection(Pages, { workspace: PI_WORKSPACE });
	const row = found.kind === "ready" ? found.rows[0] : undefined;
	if (row === undefined) return null;
	return (
		<ButtonLink
			data-memory-rail=""
			hierarchy="tertiary"
			href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
			iconStart={<NeurologyIcon />}
		>
			<span className={styles.rail}>
				{t("memory")}
				<Waiting />
			</span>
		</ButtonLink>
	);
}

/** How many wait; nothing when none does. */
function Waiting() {
	const { t, locale } = useMessages(messages);
	const hold = useHeld(OwnMemory, {}, COUNT_READ);
	const count = hold.kind === "ready" ? hold.held.data.waiting : 0;
	if (count === 0) return null;
	const number = count.toLocaleString(locale);
	return (
		<span aria-label={t("waiting", number, count === 1)} data-memory-waiting="" role="img">
			{number}
		</span>
	);
}

/** Marks the page's own row in the sidebar, which has the button already: `rail.css` hides it. */
export function OwnRowMark() {
	return <span data-memory-own-row="" />;
}
