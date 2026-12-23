// Every place as the desk uses it: one conversation read, a draft saved, wherever it is.

import * as beeper from "./beeper.ts";
import * as gmail from "./gmail.ts";
import {
	type Address,
	type Conversation,
	MAILBOXES,
	type Mailbox,
	type PlaceId,
	type Reading,
	type Saved,
} from "./types.ts";

/** Whether `place` is a mailbox. */
export const isMailbox = (place: PlaceId): place is Mailbox => (MAILBOXES as readonly string[]).includes(place);

const placeOf = ({ place }: Pick<Address, "place">) => (isMailbox(place) ? gmail : beeper);

/** Reads a conversation again. */
export const read = (address: Address, signal: AbortSignal): Promise<Reading> => placeOf(address).read(address, signal);

/** Saves `text` as a draft in `conversation`: never sent. */
export const saveDraft = (conversation: Conversation, text: string, signal: AbortSignal): Promise<Saved> =>
	placeOf(conversation).saveDraft(conversation, text, signal);
