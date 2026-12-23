// The Journal in the coding app's sidebar, with a mark while a check-in's time has come and it isn't done. Pi Roam shows
// what a folder holds besides its chats only while its things switch says so. With it off the Journal has a button at the
// top; with it on it is a row in its folder.

import { ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { MenuBookIcon, useHeld, useLinks, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentProps } from "react";
import { Pages } from "../contract.ts";
import { messages } from "../messages.ts";
import { OwnJournal } from "../own.ts";
import { useOwner } from "./data.ts";
import styles from "./journal.module.css";

const DUE_READ = ["due"] as const;

/** The mark; nothing for anyone but the owner. */
export function DueMark() {
	const { t } = useMessages(messages);
	const owner = useOwner() !== undefined;
	const hold = useHeld(OwnJournal, owner ? {} : undefined, DUE_READ);
	const due = hold.kind === "ready" ? hold.held.data.due : "";
	if (due === "") return null;
	return <span aria-label={t("waiting", due)} className={styles.due} data-journal-due={due} role="img" />;
}

/** The button at the top, while the sidebar leaves the Journal out of its folder; the owner's alone. */
export function JournalButton({ model }: Pick<ComponentProps<CodingRailSection["component"]>, "model">) {
	const owner = useOwner() !== undefined;
	return owner && model.thingsShown === "none" ? <JournalLink /> : null;
}

function JournalLink() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const found = useSelection(Pages, { workspace: PI_WORKSPACE });
	const row = found.kind === "ready" ? found.rows[0] : undefined;
	if (row === undefined) return null;
	return (
		<ButtonLink
			data-journal-rail=""
			hierarchy="tertiary"
			href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
			iconStart={<MenuBookIcon />}
		>
			<span className={styles.rail}>
				{t("title")}
				<DueMark />
			</span>
		</ButtonLink>
	);
}
