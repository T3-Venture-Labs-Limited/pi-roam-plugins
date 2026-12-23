// What every place messages come from (Beeper, a Gmail mailbox) gives the rest of the plugin: conversations of people
// who wait for him, one read again, and a draft saved. Only these; nothing here can send, react, mark or archive.

import { MAILBOXES } from "../profile.ts";

export { MAILBOXES };

/** The places he can switch on or off, as the settings list them. */
export const PLACES = [...MAILBOXES, "whatsapp", "linkedin", "x", "slack", "instagram"] as const;

/** A place he can switch on or off. */
export type PlaceId = (typeof PLACES)[number];

/** A Gmail mailbox. */
export type Mailbox = (typeof MAILBOXES)[number];

/** One message of a conversation: plain text, no HTML. */
export type Message = {
	readonly id: string;
	/** Written by him. */
	readonly mine: boolean;
	/** Who wrote it, as a person reads it. */
	readonly who: string;
	readonly text: string;
	readonly at: number;
};

/** A conversation whose newest message is someone else's. */
export type Conversation = {
	readonly place: PlaceId;
	/** The account it is in: Beeper's account id, or the mailbox. */
	readonly account: string;
	/** Its id there: Beeper's chat id, or Gmail's thread id. */
	readonly key: string;
	/** Who waits, or the group's title. */
	readonly who: string;
	/** A mail's subject, `""` for a chat. */
	readonly subject: string;
	/** Its page in Gmail; `""` for Beeper, which has none. */
	readonly link: string;
	/** Who a mail reply goes to (`name <address>`); both empty for a chat, whose draft stays in it. */
	readonly to: readonly string[];
	readonly cc: readonly string[];
	/** The newest message's id: what a click names, so an old one is refused. */
	readonly version: string;
	/** The newest messages, oldest first, at most 8, each text at most 10,000 characters. */
	readonly messages: readonly Message[];
	/** It looks sent to many (a mailing list's header): a hint for the drafting agent, never a decision. */
	readonly bulk: boolean;
	/** In a group, the id of the newest message seen that mentions him; `""` without one, and outside groups. */
	readonly mention: string;
	/** The newest mail's `Message-ID`, the same in every mailbox it reached; `""` for a chat. */
	readonly mailId: string;
};

/** A conversation read again. */
export type Reading =
	/** Someone else spoke last; `draft`: the draft there is now, as plain text (`""`: none). */
	| { readonly kind: "waiting"; readonly conversation: Conversation; readonly draft: string }
	/** He spoke last (his unsent draft is no message); `messages`: the newest, as in a `Conversation`. */
	| { readonly kind: "answered"; readonly messages: readonly Message[] }
	/**
	 * It isn't there any more, or he put it away (archived; a chat also muted): `messages` then has the newest, as he may
	 * have answered first.
	 */
	| { readonly kind: "gone"; readonly messages: readonly Message[] };

/** What a check of a place found. */
export type Found = {
	/** Conversations that are new or have a newer message than `known` says, the longest waiting first. */
	readonly conversations: readonly Conversation[];
	/** How many more wait that the limit left for the next check. */
	readonly left: number;
};

/** How a saved draft ended. */
export type Saved =
	/** Read back and found right; `draft` its id where the place gives one. */
	| { readonly kind: "saved"; readonly draft: string }
	/** A draft with other words is there: nothing was written. */
	| { readonly kind: "occupied" }
	/** It was written, but in another conversation or to other people than asked. */
	| { readonly kind: "wrong"; readonly why: string; readonly link: string };

/** Where a conversation is: enough to read it or save a draft in it. */
export type Address = Pick<Conversation, "place" | "account" | "key">;

/** A place's trouble, in words he reads. `kind` says what to do about it. */
export class PlaceError extends Error {
	readonly kind: "closed" | "sign-in" | "failed";
	constructor(kind: PlaceError["kind"], message: string) {
		super(message);
		this.name = "PlaceError";
		this.kind = kind;
	}
}

/** The most text of a message that is kept. */
const TEXT_MAX = 10_000;

/** What stands at the end of a message that was longer. */
export const CUT = "[Cut here: the rest is only in the message itself]";

/** A message's text, cut where it is too long, and saying so. */
export const kept = (text: string): string =>
	text.length <= TEXT_MAX ? text : `${text.slice(0, TEXT_MAX).trimEnd()}\n\n${CUT}`;
