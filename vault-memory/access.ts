// Whom the memory answers through an agent: the Pi's owners, and nobody else. A session's agents are asked by whoever
// writes to them, so a run counts as its askers': every person whose message it answers must be an owner. A run no
// person's message started (an automation's, another session's agent's) counts as everyone's who could have caused it:
// every person let in where it runs and in the sessions that wrote to it.

import {
	type Ctx,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, RolePersons, Things } from "@earendil-works/pi-roam/v1/server";
import type { AskedBy } from "./own.ts";

/** Whether the memory answers a run of session `session` asked by `askedBy`, read as the server in `root`. */
export async function answers(session: SessionId, askedBy: AskedBy, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	for (const person of new Set(askedBy.people)) if (!(await isOwner(person, root))) return false;
	const places = askedBy.people.length === 0 ? [session, ...askedBy.sessions] : askedBy.sessions;
	return places.length === 0 || ownersOnly(places, root);
}

/**
 * Whether `askedBy` is owners who wrote themselves, and nobody else: what a run may save in the notes. Stricter than
 * `answers`: a run no message of theirs started, or that another chat's agent wrote in, may not.
 */
export async function asksThemselves(askedBy: AskedBy, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	if (askedBy.people.length === 0 || askedBy.sessions.length > 0) return false;
	for (const person of new Set(askedBy.people)) if (!(await isOwner(person, root))) return false;
	return true;
}

/** Whether nobody but owners is let in on any of `places`. */
async function ownersOnly(places: readonly SessionId[], root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const things = await root.get(Things, {});
	// Everyone with a role anywhere in the Pi: a role above a session reaches it too.
	const { persons } = await root.get(RolePersons, { workspace: PI_WORKSPACE });
	for (const person of persons.value) {
		if (await isOwner(person, root)) continue;
		for (const place of places)
			if ((await things.answerOf({ workspace: place, thing: place, callerKey: keyOf(person) }, root)) !== null)
				return false;
	}
	return true;
}

/** Whether `person` is an owner of the Pi now. */
export async function isOwner(person: PersonId, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	return (await root.get(OwnerAccess, { callerKey: keyOf(person) })).owner.value;
}

/** A person's caller key: it reads their id alone (the name is no part of it). */
function keyOf(person: PersonId) {
	return callerKey({ kind: "person", person, name: "" });
}
