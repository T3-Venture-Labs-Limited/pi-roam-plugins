// What is on its way into a session: a request for its message box, and the change a session was started for, to be
// pinned there. A button beside the chat (or in the app, which opens the session first) leaves it here, and the
// session's composer takes it once it shows. Kept in the page only; a new one takes the place of one not taken yet.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Pin } from "./contract.ts";

/** What is left for a session: the text for its message box, and a change to pin. */
export type Left = { readonly text: string; readonly pin?: Pin };

const waiting = new Map<SessionId, Left>();
const listeners = new Set<() => void>();

/** Leaves `left` for `session`. */
export function leave(session: SessionId, left: Left): void {
	waiting.set(session, left);
	for (const listener of listeners) listener();
}

/** Takes what was left for `session`; from then on nothing is. */
export function take(session: SessionId): Left | undefined {
	const left = waiting.get(session);
	waiting.delete(session);
	return left;
}

/** Calls `listener` whenever something is left, until the returned function is called. */
export function onLeft(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
