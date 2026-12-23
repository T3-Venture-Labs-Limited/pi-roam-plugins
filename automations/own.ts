// What only the plugin's own facets share.

import { method, nul, obj, Server, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { AutomationId, SaidRun } from "./contract.ts";
import { automationsPlugin } from "./plugin.ts";

/** The path webhook calls are sent to, before the automation's id. */
export const HOOK_BASE = automationsPlugin.route("hook");

/** The path automation `automation`'s webhook answers at. */
export function hookPath(automation: AutomationId): string {
	return `${HOOK_BASE}/${automation}`;
}

/** What a session tells the server of a run it had (`RunReports.ended`). */
export const Ended = obj({
	automation: AutomationId,
	run: str({ min: 1, max: 200 }),
	said: SaidRun,
});

/** Where a session's own worker tells how its runs ended: its session is the worker's, never an argument it chooses. */
export const RunReports = automationsPlugin.remote("reports", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { ended: method(Ended) },
});

/** What a session's own records say of a run, asked by the server when nobody told (`results.ts`). */
export const RunRecords = automationsPlugin.remote("records", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		/** `null`: the session has no message of this run. */
		read: method(obj({ automation: AutomationId, run: str({ min: 1, max: 200 }) }), union([SaidRun, nul()])),
	},
});

/** The id a run's message has for its sender, and the one the session keeps it under. */
export const messageId = (automation: AutomationId, run: string): string => `${automation}:${run}`;
export const keptId = (automation: AutomationId, run: string): string =>
	`inputs:plugin:${automationsPlugin.name}:${messageId(automation, run)}`;
