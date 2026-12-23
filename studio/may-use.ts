// Who an agents' tool call is for, decided on the server: the studio spends its owner's money and shows its owner's
// gallery, and a session's agents act for whoever writes to them. So a call counts for the person whose input the agents
// work on (the worker reads it from the conversation: `asker.ts`), who needs Use on the studio. With no person behind it
// (an automation's session, another agent's message) everyone given a role right on the session needs it: a session
// nobody but the owner's own plugins wrote to passes, one a guest was let into doesn't.
import {
	type Ctx,
	callerKeyOf,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { RolePersons, Things } from "@earendil-works/pi-roam/v1/server";
import type { StudioId } from "./contract.ts";
import { messages } from "./messages.ts";

/** Refuses a call of `session`'s agents for `asker` unless who it is for may use studio `studio`. */
export async function checkAsker(
	studio: StudioId,
	session: SessionId,
	asker: PersonId | null,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const persons = asker === null ? await letInto(session, ctx) : [asker];
	for (const person of persons) {
		const answer = await things.answerOf(
			{ workspace: pi, thing: studio, callerKey: callerKeyOf({ kind: "person", person }) },
			ctx,
		);
		if (answer?.ticks.includes("use") !== true) {
			throw forbidden(
				asker === null
					? "studio: someone in this session may not use Studio, so its agents can't use it unasked; a person who may use it can ask for it here"
					: "studio: the person asking may not use Studio; the owner of this Pi can give them a role on it (Editor on the Studio thing)",
				{ message: messages.message("notAllowed") },
			);
		}
	}
}

/** The persons with a role given right on `session`. */
async function letInto(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<readonly PersonId[]> {
	const roles = await ctx.get(RolePersons, { workspace: session });
	try {
		return await until(roles.persons, () => true, ctx);
	} finally {
		roles.release();
	}
}
