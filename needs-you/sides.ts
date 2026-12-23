// The two Inboxes and what is in which: every place is on one side, so nothing shows twice.

import { MAILBOXES, PLACES, type PlaceId } from "./places/types.ts";
import { MAILBOX_SIDES } from "./profile.ts";

/** The Inboxes. */
export const SIDES = ["personal", "company"] as const;

/** One of the Inboxes. */
export type Side = (typeof SIDES)[number];

const SIDE_OF: Readonly<Record<PlaceId, Side>> = {
	...MAILBOX_SIDES,
	instagram: "company",
	whatsapp: "personal",
	linkedin: "personal",
	x: "personal",
	slack: "personal",
};

/** Which Inbox `place` is in. */
export const sideOf = (place: PlaceId): Side => SIDE_OF[place];

/** The places of an Inbox, in the settings' order. */
export const placesOf = (side: Side): readonly PlaceId[] => PLACES.filter((place) => sideOf(place) === side);

/** What he filters by: mail together, each messenger by itself. */
export type Channel = "email" | Exclude<PlaceId, (typeof MAILBOXES)[number]>;

/** The channel `place` belongs to. */
export const channelOf = (place: PlaceId): Channel =>
	(MAILBOXES as readonly string[]).includes(place) ? "email" : (place as Channel);

/** The channels of an Inbox, in the filter's order. */
export const channelsOf = (side: Side): readonly Channel[] => [...new Set(placesOf(side).map(channelOf))];
