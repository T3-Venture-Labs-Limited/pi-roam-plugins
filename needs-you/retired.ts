// What the page before this one kept about chats ("Needs you", 0.1): emptied once at a start, as those tables held whole
// messages of his chats. The tables themselves stay, empty: a store has no way to drop one.

import {
	arr,
	bool,
	contribute,
	type EpochMs,
	type FacetHost,
	int,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	query,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { needsPlugin } from "./plugin.ts";

const Chats = needsPlugin.table("chats", {
	version: 1,
	columns: {
		session: str(),
		name: str(),
		run: str(),
		reason: str(),
		busy: int(),
		answeredAt: int<EpochMs>(),
		knownAt: int<EpochMs>(),
		failureKnown: bool(),
	},
	key: ["session"],
});

const Items = needsPlugin.table("items", {
	version: 1,
	columns: {
		item: str(),
		kind: str(),
		session: str(),
		conversation: str(),
		title: str(),
		version: str(),
		text: str(),
		reason: str(),
		choices: json(arr(str()), { version: 1 }),
		asks: bool(),
		at: int<EpochMs>(),
		state: str(),
		snoozedUntil: int<EpochMs>(),
		handledAt: int<EpochMs>(),
	},
	key: ["item"],
	indexes: {
		listed: ["state", "kind", "at"],
		session: ["session", "kind"],
		handled: ["state", "handledAt"],
		snoozed: ["snoozedUntil"],
	},
});

const Outbox = needsPlugin.table("outbox", {
	version: 1,
	columns: {
		id: str(),
		item: str(),
		end: str(),
		session: str(),
		conversation: str(),
		text: str(),
		person: str(),
		personName: str(),
	},
	key: ["id"],
});

const PAGE = 500;

/** The old tables, to be emptied. A table belongs to its object: this one has the old one's name. */
export const Retired = needsPlugin.local("chats", {
	version: 1,
	params: {},
	members: { empty: method(obj({})) },
});

/** Empties what the page before this one kept, at the start. */
export function serveRetired(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Retired, (_params, self) => {
		const items = self.table(Items);
		const outbox = self.table(Outbox);
		const chats = self.table(Chats);
		return {
			empty: async (_args, ctx) => {
				for (;;) {
					const more = await self.tx(async (tx) => {
						const old = await tx.page(items, query(Items), PAGE);
						const unsent = await tx.page(outbox, query(Outbox), PAGE);
						const known = await tx.page(chats, query(Chats), PAGE);
						for (const { item } of old.items) tx.delete(items, { item });
						for (const { id } of unsent.items) tx.delete(outbox, { id });
						for (const { session } of known.items) tx.delete(chats, { session });
						return old.items.length + unsent.items.length + known.items.length > 0;
					}, ctx);
					if (!more) return null;
				}
			},
		};
	});
	contribute(host, needsPlugin.id("empty-retired"), (self) => {
		const retired = self.get(Retired, {});
		self.onLive((ctx) =>
			retired
				.empty({}, ctx)
				.then(() => undefined)
				.catch((error: unknown) => reportError("needs-you: emptying what the old page kept", error, ctx)),
		);
	});
}
