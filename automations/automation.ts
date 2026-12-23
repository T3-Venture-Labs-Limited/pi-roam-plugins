// The automation kind on the server: what an automation is for one caller. The things layer admits; every change is
// checked against what its maker may do (`access.ts`) and makes them who its runs act as. An agent whose rights don't
// reach (new sessions beside its own) still gets its automation, switched off, waiting for a person who may to switch
// it on.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	invalid,
	isChordError,
	NO_TIME,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerOf, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { checkRights } from "./access.ts";
import { AutomationKind, FIRST_LIMITS, type LogRow, type Settings } from "./contract.ts";
import { generateSecret, secretHint } from "./engine/auth.ts";
import { renderPrompt, renderTitle } from "./engine/prompt.ts";
import { ScheduleError } from "./engine/schedule.ts";
import { messages } from "./messages.ts";
import { hookPath } from "./own.ts";
import { sampleEvent } from "./sample.ts";
import { changed, checkedSettings, checkRunnable } from "./settings.ts";
import { AutomationsStore, type StoredAutomation } from "./store.ts";

/** What an automation shows while its row isn't there (it is being removed). */
const NOTHING: Settings = {
	description: "",
	source: { kind: "webhook", auth: "token", events: [] },
	target: { session: "new", model: null, tools: "read", title: "", location: null },
	prompt: " ",
	limits: FIRST_LIMITS,
};

/** The most JSON a sample event takes. */
const PAYLOAD_MAX = 200_000;

/** Serves the automation kind on `host`. */
export function serveAutomation(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AutomationKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(AutomationsStore, {});
			const things = self.get(Things, {});
			const runtime = self.registry(ServerRuntime);
			const rows = self.liveQuery(store.automations.one, { automation: thing }, { first: 1 });
			let runs: ReturnType<typeof runsOf> | undefined;
			const runsOf = () => self.list("runs", [[store.runs.of, { automation: thing }]], { first: 25 });
			const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Ctx<PiRoamPrincipal>) =>
				runtime.value.host.root(fn, ctx);
			/** Its row as stored now. */
			const row = async (ctx: Ctx<PiRoamPrincipal>): Promise<StoredAutomation> => {
				const [stored] = (await store.automations.one.page({ automation: thing }, 1, ctx)).items;
				if (stored === undefined) throw invalid("args", "automations: this automation is gone");
				return stored;
			};
			return {
				settings: () => self.derive([rows], ([{ rows }]) => rows[0]?.settings ?? NOTHING),
				enabled: () => self.derive([rows], ([{ rows }]) => rows[0]?.enabled ?? false),
				status: () =>
					self.derive([rows, store.paused], ([{ rows }, paused]) => {
						const [stored] = rows;
						return {
							nextAt: stored?.nextAt ?? NO_TIME,
							failures: stored?.failures ?? 0,
							off: stored?.off ?? "",
							actsAs: stored?.actsAs ?? { kind: "server" },
							hookPath: stored?.settings.source.kind === "webhook" ? hookPath(thing) : "",
							secretHint: stored?.secretHint ?? "",
							session: stored?.settings.target.session === "one" ? stored.session : ("" as SessionId),
							paused,
						};
					}),
				runs: () => {
					runs ??= runsOf();
					return runs.value;
				},
				moreRuns: async (ctx) => {
					await runs?.more(ctx);
					return null;
				},
				log: async ({ limit }, ctx) => {
					const filter = { automation: thing, ignored: true };
					const runs: LogRow[] = [];
					for (let after = ""; ; ) {
						const part = await store.logPart({ of: [thing], filter, timeZone: "UTC", after }, ctx);
						runs.push(...part.days.flatMap((day) => [...day.runs].reverse()));
						if (part.next === "" || runs.length >= limit) break;
						after = part.next;
					}
					return { runs: runs.slice(0, limit).map((run) => ({ ...run, line: "" })) };
				},
				change: async (change, ctx) => {
					const stored = await row(ctx);
					const enabled = await asServer(async (root) => {
						const settings = await checkedSettings(changed(stored.settings, change), { workspace, caller }, root);
						const reaches = await mayRun(workspace, settings, caller, root);
						if (stored.enabled && reaches) checkRunnable(settings.source);
						await store.change({ automation: thing, settings, actsAs: caller }, root);
						return reaches;
					}, ctx);
					// Its new setter's rights don't reach: off until someone whose do switches it on.
					if (!enabled && stored.enabled)
						await store.switchOn({ automation: thing, on: false, off: "approval" }, ctx);
					return null;
				},
				switchOn: async ({ on }, ctx) => {
					if (on) {
						const { settings } = await row(ctx);
						checkRunnable(settings.source);
						await asServer((root) => checkRights(workspace, settings, caller, root), ctx);
					}
					await store.switchOn({ automation: thing, on, off: "", ...(on ? { actsAs: caller } : {}) }, ctx);
					return null;
				},
				runNow: async ({ payload }, ctx) => {
					checkPayload(payload);
					const stored = await row(ctx);
					await asServer((root) => checkRights(workspace, stored.settings, stored.actsAs, root), ctx);
					const name = (await things.nameOf({ thing }, ctx)) ?? "";
					const event = await sampleEvent(stored.settings.source, payload, runtime.value.home, Date.now());
					const run = await store.start({ automation: thing, name, event, test: true, quiet: false }, ctx);
					if (run === null) throw invalid("args", "automations: this automation is gone");
					return run;
				},
				preview: async ({ change, payload }, ctx) => {
					checkPayload(payload);
					const stored = await row(ctx);
					const settings = changed(stored.settings, change ?? {});
					const event = await sampleEvent(settings.source, payload, runtime.value.home, Date.now()).catch(
						(error) => {
							throw error instanceof ScheduleError ? invalid("args", `automations: ${error.message}`) : error;
						},
					);
					const name = (await things.nameOf({ thing }, ctx)) ?? "";
					const input = {
						automation: { name, prompt: settings.prompt, maxEventChars: settings.limits.eventChars },
						event: { ...event, test: true },
					};
					return { prompt: renderPrompt(input), title: renderTitle(settings.target.title, input) };
				},
				newSecret: async (_args, ctx) => {
					const stored = await row(ctx);
					const { source } = stored.settings;
					if (source.kind !== "webhook" || source.auth === "none")
						throw invalid("args", "automations: this automation takes no secret", {
							message: messages.message("noSecretHere"),
						});
					const secret = generateSecret();
					const secrets = await ctx.get(Secrets, {});
					const token = await secrets.put({ thing, value: new TextEncoder().encode(secret) }, ctx);
					await store.keepSecret({ automation: thing, token, hint: secretHint(secret) ?? "" }, ctx);
					// The one before proves nothing any more; what a stop leaves behind goes with the thing.
					if (stored.secret !== "") await secrets.remove({ thing, token: stored.secret }, ctx);
					return { secret };
				},
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			const caller = callerOf(by);
			const settings = await checkedSettings(input.settings, { workspace, caller }, ctx);
			const reaches = await mayRun(workspace, settings, caller, ctx);
			const enabled = (input.enabled ?? true) && reaches;
			if (enabled) checkRunnable(settings.source);
			const store = await ctx.get(AutomationsStore, {});
			await store.create(
				{ automation: thing, settings, enabled, off: reaches ? "" : "approval", actsAs: caller },
				ctx,
			);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AutomationsStore, {})).clear({ automation: thing }, ctx);
		},
	});
}

/**
 * Whether `caller`'s rights reach what `settings` asks: `false` for agents whose don't (their automation waits for a
 * person), refused for a person.
 */
async function mayRun(
	workspace: Parameters<typeof checkRights>[0],
	settings: Settings,
	caller: Caller,
	root: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	try {
		await checkRights(workspace, settings, caller, root);
		return true;
	} catch (error) {
		if (caller.kind === "agent" && isChordError(error, "forbidden")) return false;
		throw error;
	}
}

/** Refuses a sample event too large to run. */
function checkPayload(payload: unknown): void {
	if (payload !== undefined && (JSON.stringify(payload) ?? "").length > PAYLOAD_MAX)
		throw invalid("args", `automations: a sample event is at most ${PAYLOAD_MAX} characters of JSON`);
}
