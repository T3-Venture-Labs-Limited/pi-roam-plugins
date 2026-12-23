// The pages in the coding app's sidebar, each with the number of what waits. Pi Roam shows what a folder holds besides
// its chats only while its things switch says so. So with it off they have buttons at the top;
// with it on they are rows in their folders. The page the Inboxes came from has a row too, which can't be removed: our
// icon marks it and the stylesheet hides it.

import { ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	EditSquareIcon,
	ForumIcon,
	useHeld,
	useLinks,
	useMessages,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentProps } from "react";
import { OwnContent } from "../content/own.ts";
import { CONTENTS, INBOXES, Pages } from "../contract.ts";
import { messages } from "../messages.ts";
import { OwnInbox } from "../own.ts";
import type { Side } from "../sides.ts";
import { useOwner } from "./data.ts";
import styles from "./inbox.module.css";

const COUNT_READ = ["counts"] as const;
const OPEN_READ = ["open"] as const;

/** A number at the end of a row, with what it counts for who can't see where it stands. */
function Badge({ count, label, of }: { readonly count: number; readonly label: string; readonly of: string }) {
	const { locale } = useMessages(messages);
	if (count === 0) return null;
	return (
		<span aria-label={label} className={styles.count} data-inbox-count={of} role="img">
			{count.toLocaleString(locale)}
		</span>
	);
}

/** How many wait in Inbox `side`; nothing for anyone but the owner. */
export function Count({ side }: { readonly side: Side }) {
	const { t, locale } = useMessages(messages);
	const owner = useOwner() !== undefined;
	const hold = useHeld(OwnInbox, owner ? { side } : undefined, COUNT_READ);
	const count = hold.kind === "ready" ? hold.held.data.counts.reply : 0;
	return <Badge count={count} label={t("waiting", count.toLocaleString(locale), count === 1)} of={side} />;
}

/** How many ideas wait on the Content page of `side`; nothing for anyone but the owner. */
export function IdeasCount({ side }: { readonly side: Side }) {
	const { t, locale } = useMessages(messages);
	const owner = useOwner() !== undefined;
	const hold = useHeld(OwnContent, owner ? { side } : undefined, OPEN_READ);
	const count = hold.kind === "ready" ? hold.held.data.open : 0;
	return (
		<Badge count={count} label={t("openIdeas", count.toLocaleString(locale), count === 1)} of={`content-${side}`} />
	);
}

/** The buttons at the top, while the sidebar leaves the pages out of their folders; the owner's alone. */
export function Buttons({ model }: Pick<ComponentProps<CodingRailSection["component"]>, "model">) {
	const owner = useOwner() !== undefined;
	return owner && model.thingsShown === "none" ? <Links /> : null;
}

/** The pages in the order of the buttons. */
const BUTTONS = [
	{ of: INBOXES.personal, label: "railPersonal", icon: ForumIcon, number: <Count side="personal" /> },
	{ of: INBOXES.company, label: "railCompany", icon: ForumIcon, number: <Count side="company" /> },
	{
		of: CONTENTS.personal,
		label: "railContentPersonal",
		icon: EditSquareIcon,
		number: <IdeasCount side="personal" />,
	},
	{ of: CONTENTS.company, label: "railContentCompany", icon: EditSquareIcon, number: <IdeasCount side="company" /> },
] as const;

function Links() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const found = useSelection(Pages, { workspace: PI_WORKSPACE });
	if (found.kind !== "ready") return null;
	return BUTTONS.map(({ of, label, icon: Icon, number }) => {
		const row = found.rows.find(({ kind }) => kind === of.name);
		if (row === undefined) return null;
		return (
			<ButtonLink
				data-inbox-rail={label}
				hierarchy="tertiary"
				href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
				iconStart={<Icon />}
				key={label}
			>
				<span className={styles.rail}>
					{t(label)}
					{number}
				</span>
			</ButtonLink>
		);
	});
}

/** Marks the old page's row in the sidebar. */
export function OldRowMark() {
	return <span data-inbox-old-row="" />;
}
