// The changes pinned to a chat, on the server: a row per pin, and `Pins { session }` for the people in the chat. Whoever
// may write to the chat's agents pins and unpins; everyone present reads which are pinned.

import {
	type Admission,
	type AdmitSelf,
	allow,
	callerKeyOf,
	deny,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	forbidden,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { PINS_MAX, Pin, Pins } from "./contract.ts";
import { messages } from "./messages.ts";
import { openspecPlugin } from "./plugin.ts";

/** What names a pin in its chat. */
const Key = { machine: str<MachineId>(), main: str(), name: str() };

/** Every chat's pins; it checks no caller. */
const PinsStore = openspecPlugin.local("pins-store", {
	version: 1,
	params: {},
	members: {
		/** The pins of a chat, oldest first. */
		pins: queries(Pin, { ofSession: obj({ session: SessionId }) }),
		put: method(obj({ session: SessionId, pin: Pin })),
		remove: method(obj({ session: SessionId, ...Key })),
	},
});

/** One row per pin. Index `by_time`: a chat's pins in the order they were made. */
const PinRows = openspecPlugin.table("pins", {
	version: 1,
	columns: { session: SessionId, ...Key, folder: str(), at: EpochMs },
	key: ["session", "machine", "main", "name"],
	indexes: { by_time: ["session", "at"] },
});

/** Serves `Pins` and its store on `host`. */
export function servePins(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PinsStore, (_params, self) => {
		const rows = self.table(PinRows);
		const ofSession = ({ session }: { session: SessionId }) =>
			query(PinRows)
				.where((c) => eq(c.session, session))
				.orderBy((c) => c.at, "asc");
		return {
			pins: self.queries(
				rows,
				{ map: ({ machine, main, folder, name }) => ({ machine, main, folder, name }) },
				{ ofSession },
			),
			put: ({ session, pin }, ctx) =>
				self.tx(async (tx) => {
					const { machine, main, name } = pin;
					if ((await tx.get(rows, { session, machine, main, name })) !== undefined) return null;
					if ((await tx.page(rows, ofSession({ session }), PINS_MAX)).items.length >= PINS_MAX)
						throw invalid("args", `openspec: more than ${PINS_MAX} pins`, {
							message: messages.message("tooManyPins", PINS_MAX),
						});
					tx.put(rows, { session, ...pin, at: epochNow() });
					return null;
				}, ctx),
			remove: (key, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, key)) !== undefined) tx.delete(rows, key);
					return null;
				}, ctx),
		};
	});
	host.serve(
		Pins,
		({ session }, principal, _admitted, self) => {
			const store = self.get(PinsStore, {});
			const rows = self.liveQuery(store.pins.ofSession, { session }, { first: PINS_MAX });
			const callerKey = callerKeyOf(callerOfPrincipal(principal));
			const { answer } = self.get(SessionAccess, { session, callerKey });
			const mayPin = self.derive([answer], ([given]) => given?.ticks.includes("send") === true);
			const must = () => {
				if (!mayPin.value)
					throw forbidden("openspec: only who may write here pins", { message: messages.message("mayNotPin") });
			};
			return {
				pins: self.derive([rows], ([found]) => found.rows),
				mayPin,
				pin: async (pin, ctx) => {
					must();
					return store.put({ session, pin }, ctx);
				},
				unpin: async (key, ctx) => {
					must();
					return store.remove({ session, ...key }, ctx);
				},
			};
		},
		{ admit: admitPresent },
	);
}

const NOT_HERE: Admission<never> = deny("openspec: not a person in this chat");
const PRESENT: Admission<Record<string, never>> = allow({});

/** A person present in the session, live. */
function admitPresent({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal, self: AdmitSelf) {
	const caller = callerOfPrincipal(principal);
	return self.derive([givesTo(self, session, caller)], ([given]) =>
		caller.kind === "person" && Object.hasOwn(given, session) ? PRESENT : NOT_HERE,
	);
}
