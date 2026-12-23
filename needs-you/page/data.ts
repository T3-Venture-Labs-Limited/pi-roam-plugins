// What the page reads: the owner's object of its side, and one conversation at a time. A conversation is read when it
// opens and the next one ahead of it, so going through them never waits.

import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { type Held, useAction, useMe } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnInbox, Row, Talk } from "../own.ts";

/** Whether the page is the owner's. */
export function useOwner(): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && me.owner ? me.person : undefined;
}

/** What the page always holds; the other lists come with what shows them. */
export const INBOX_READ = ["reply", "counts", "checks"] as const;

export type HeldInbox = Held<typeof OwnInbox, typeof INBOX_READ>;

/** How many conversations or ideas the page keeps. */
const KEPT_MAX = 60;

/** What a list's line names: its id, and a mark that changes with anything of it. */
type Marked = { readonly id: string; readonly mark: string };

/** What is known of a line's own: `error` says why it couldn't be read. */
export type Shown<T> = { readonly value?: T | undefined; readonly error?: string | undefined };

/**
 * What `row` names, as it is known, and that of `next` read ahead, so going through a list never waits. While a newer one
 * is read the older one shows; without `value` nothing of it is here yet. `read`: the same function while the page lives.
 */
export function useAhead<T>(
	held: Parameters<typeof useAction>[0],
	row: Marked | undefined,
	next: Marked | undefined,
	read: (id: string, ctx: Context) => Promise<{ readonly mark: string; readonly value: T } | null>,
): Shown<T> {
	const { overlap } = useAction(held);
	const kept = useRef(new Map<string, { readonly mark: string; readonly value: T }>());
	const asked = useRef(new Set<string>());
	const failed = useRef(new Map<string, string>());
	const [, tell] = useState(0);
	const [id, mark, nextId, nextMark] = [row?.id, row?.mark, next?.id, next?.mark];
	useEffect(() => {
		for (const [wanted, as] of [
			[id, mark],
			[nextId, nextMark],
		]) {
			if (wanted === undefined || as === undefined) continue;
			const key = `${wanted} ${as}`;
			if (kept.current.get(wanted)?.mark === as || asked.current.has(key)) continue;
			asked.current.add(key);
			void overlap((ctx) => read(wanted, ctx)).then((answer) => {
				asked.current.delete(key);
				if (answer.kind === "failed") {
					failed.current.set(wanted, answer.error);
					tell((count) => count + 1);
					return;
				}
				failed.current.delete(wanted);
				// Gone meanwhile: its line goes too.
				if (answer.value === null) return;
				const { current } = kept;
				current.delete(wanted);
				current.set(wanted, answer.value);
				for (const oldest of current.keys()) {
					if (current.size <= KEPT_MAX) break;
					current.delete(oldest);
				}
				tell((count) => count + 1);
			});
		}
	}, [id, mark, nextId, nextMark, read, overlap]);
	if (id === undefined) return {};
	return { value: kept.current.get(id)?.value, error: failed.current.get(id) };
}

/** The conversation of `row`, and that of `next` read ahead. */
export function useTalk(held: HeldInbox, row: Row | undefined, next: Row | undefined): Shown<Talk> {
	const read = useCallback(
		async (talk: string, ctx: Context) => {
			const found = await held.plain.read({ talk }, ctx);
			return found === null ? null : { mark: found.mark, value: found.talk };
		},
		[held],
	);
	const marked = (of: Row | undefined) => (of === undefined ? undefined : { id: of.talk, mark: of.mark });
	return useAhead(held, marked(row), marked(next), read);
}
