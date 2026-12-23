// What the page says after a press, one line at a time, with Undo where the press can be taken back.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import { messages } from "../messages.ts";
import type { Outcome } from "../own.ts";

/** A line after a press; `undo` takes the press back. */
export type Said = {
	/** The conversation it is about. */
	readonly of: string;
	readonly text: string;
	readonly undo?: () => void;
	/** What the button for `undo` says, when it isn't Undo. */
	readonly label?: string;
	/** It didn't work. */
	readonly failed?: true;
};

/** Says a line. */
export type Say = (said: Said) => void;

/** The line for a press that didn't come to `done`. */
export function useNotDone(): (outcome: Outcome) => string {
	const { t } = useMessages(messages);
	return useCallback(
		({ kind, why }: Outcome) => {
			switch (kind) {
				case "changed":
					return t("saidChanged");
				case "answered":
					return t("saidAnswered");
				case "occupied":
					return t("saidOccupied");
				case "wrong":
					return t("saidWrong", why);
				case "failed":
					return t("saidFailed", why);
				default:
					return t("saidGone");
			}
		},
		[t],
	);
}
