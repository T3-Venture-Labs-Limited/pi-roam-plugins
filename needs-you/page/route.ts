// The page's piece of the address: the conversation that is open, so Back returns to the list and a reload shows it.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The open conversation's id; `""`: the list. */
export type InboxRoute = string;

const TALK = /^[A-Za-z0-9._-]{1,200}$/;

export const inboxRoute: RouteShape<InboxRoute> = {
	parse: ([talk, ...rest]) => {
		if (talk === undefined) return { value: "", inner: [] };
		return rest.length === 0 && TALK.test(talk) ? { value: talk, inner: [] } : undefined;
	},
	format: (talk) => (talk === "" ? [] : [talk]),
};
