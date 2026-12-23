// What a Content page reads: the owner's object of its side, and one idea at a time.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { Held } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import type { Idea, IdeaRow, OwnContent, Placed } from "../../content/own.ts";
import { type Shown, useAhead } from "../data.ts";

/** What the page holds: light lines, and how the side stands. */
export const CONTENT_READ = ["rows", "desk"] as const;

export type HeldContent = Held<typeof OwnContent, typeof CONTENT_READ>;

/** What a line names: an idea, or a post that is only in Typefully. */
export type Entry = { readonly idea: Idea | null; readonly post: Placed | null };

/** The idea or post of `row`, and that of `next` read ahead. */
export function useEntry(held: HeldContent, row: IdeaRow | undefined, next: IdeaRow | undefined): Shown<Entry> {
	const read = useCallback(
		async (id: string, ctx: Context) => {
			const found = await held.plain.read({ id }, ctx);
			return found === null ? null : { mark: found.mark, value: { idea: found.idea, post: found.post } };
		},
		[held],
	);
	return useAhead(held, row, next, read);
}
