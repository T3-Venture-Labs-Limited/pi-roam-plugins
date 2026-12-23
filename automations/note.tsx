// A run's message in the transcript: which automation started it and why, its full text on request.

import { Button } from "@earendil-works/elanor-react";
import { BoltIcon, CalendarMonthIcon, FolderOpenIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import type { RunNote } from "./contract.ts";
import { messages } from "./messages.ts";

const ICONS = { schedule: CalendarMonthIcon, webhook: BoltIcon, file: FolderOpenIcon, composio: BoltIcon } as const;

/** The note's body, under the sender's line; `text` what the model read. */
export function RunNoteView({ note, text }: { readonly note: RunNote; readonly text: string | undefined }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const Icon = ICONS[note.source];
	const why = note.test
		? t("noteHand")
		: note.source === "schedule"
			? t("noteSchedule", plainTime(note.why))
			: note.why;
	return (
		<div className={styles.note} data-automation-note={note.automation}>
			<span className={styles.noteWhy}>
				<Icon aria-hidden="true" />
				<span>{note.tools === "read" ? `${why} · ${t("noteRead")}` : why}</span>
			</span>
			{text === undefined ? null : (
				<Button density="compact" hierarchy="tertiary" onClick={() => setOpen(!open)}>
					{t(open ? "noteHide" : "noteShow")}
				</Button>
			)}
			{open ? <pre className={styles.noteText}>{text}</pre> : null}
		</div>
	);
}

/** A zoned time as people read it: `2026-12-24T09:00:00+07:00[Asia/Jakarta]` is `2026-12-24 09:00 (Asia/Jakarta)`. */
function plainTime(text: string): string {
	const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}).*\[([^\]]+)\]$/.exec(text);
	return match === null ? text : `${match[1]} ${match[2]} (${match[3]})`;
}
