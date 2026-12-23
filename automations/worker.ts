// Automations on a session's worker: the agents' tools for them, and the gate on a run that may only read.
//
// The gate is ohmydsh's read-only guard: while a run started by an automation set to "only read" goes on, the agent's
// tool calls (a script's too) pass only if they read. A run that a person's message started has none, so a person who
// writes in that session works with it as usual.

import {
	agentTool,
	arr,
	bool,
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	described,
	idOf,
	int,
	lit,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Static,
	str,
	ThingsList,
	union,
	unknown,
	until,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { drawnInput, LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, type EntryId, hook, LiveDoc, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	HarnessPlugins,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	AutomationId,
	AutomationKind,
	ComputerClock,
	FIRST_LIMITS,
	OUTCOMES,
	PROMPT_MAX,
	RunEntry,
	type RunNote,
	RunRow,
	RunSource,
	Settings,
	type SettingsChange,
	Sibling,
	type Source,
	WEBHOOK_AUTHS,
} from "./contract.ts";
import { nextTimes, readSchedule, ScheduleError } from "./engine/schedule.ts";
import { COMPUTER, ruleOf, type SimpleRepeat, WEEKDAYS } from "./engine/schedule-form.ts";
import { automationsPlugin } from "./plugin.ts";
import { readsOnly } from "./read-tools.ts";
import { serveReports } from "./report.ts";

export default defineFacet((host, self) => {
	thingTools(self, AutomationKind, {
		description:
			"Automations: run an agent later, regularly, or when a webhook is called or a file lands in a folder.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), read(), change(), switchTool(), run(), runs(here), times()],
	});
	serveReports(host);
	contribute(host, automationsPlugin.id("gate"), (part) => {
		part.contribute(HarnessPlugins, [READ_GATE]);
	});
});

/** How to use the tools, on demand (`api("superdao__automations__automation")`). */
const INSTRUCTIONS = [
	"Use these when a person asks for something later (“remind me at 5”), regularly (“every weekday at 9”) or when " +
		"something happens (“when a PDF lands in ~/Inbox”, “when CI calls you”). Make nothing they didn't ask for.",
	"Times are what this computer's clock shows, and stay so when its time zone changes (a laptop that travels): leave " +
		"`timeZone` out. Name one (IANA, like Asia/Jakarta) only for a time that belongs to a place (“9 in New York”, a " +
		"meeting with people there). Always tell the person the next time you set and its zone.",
	"A run gets only `prompt`: write it so an agent that sees nothing of this conversation can do it (what, where, how " +
		"to report). In `one` session it sees that session's earlier messages. For an event, say what to do with it and " +
		"when to do nothing.",
	"Once made, try it with run, and look at runs when someone asks whether it ran or why it didn't.",
	"In an event's prompt use {{event_fenced}} (the whole event, marked as untrusted), {{event.<field>}}, " +
		"{{file.path}}, {{file.name}}, {{file.dirname}}, {{file.dir}}, {{received_at}}, {{automation}}; in a schedule's " +
		"{{scheduled_for}}, {{received_at}}, {{automation}}.",
].join("\n");

/** Where an automation's id comes from, as the tools' descriptions say it. */
const FROM = `\`automation\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

const Zone = opt(
	described(
		str({ min: 1, max: 100 }),
		"Leave out: this computer's time zone, also after it changes. Or the one place's zone it stays in, like Europe/Berlin.",
	),
);
const Time = described(str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }), "The time of day, HH:MM.");

/** When it runs, as the tools take it: a friendly schedule, an iCal rule, a webhook or a file. */
const When = union([
	obj({
		kind: lit("once"),
		at: described(str({ max: 40 }), "A local date and time, 2026-12-24T09:00."),
		timeZone: Zone,
	}),
	obj({ kind: lit("daily"), time: Time, timeZone: Zone }),
	obj({ kind: lit("weekdays"), time: Time, timeZone: Zone }),
	obj({ kind: lit("weekly"), days: arr(oneOf(...WEEKDAYS), { min: 1, max: 7 }), time: Time, timeZone: Zone }),
	obj({ kind: lit("interval"), minutes: int({ min: 1, max: 10_080 }) }),
	obj({
		kind: lit("rule"),
		rule: described(
			str({ min: 1, max: 2_000 }),
			"Two lines: DTSTART:20261224T090000 (this computer's time zone, also after it changes; DTSTART;TZID=Asia/Jakarta:… " +
				"stays in that one) and RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
		),
	}),
	obj({
		kind: lit("webhook"),
		auth: opt(
			described(oneOf(...WEBHOOK_AUTHS), "token by default; hmac-sha256 is GitHub's; none: this machine only."),
		),
		events: opt(arr(str({ min: 1, max: 100 }), { max: 50 })),
	}),
	obj({
		kind: lit("file"),
		folder: described(str({ min: 1, max: 1_000 }), "A folder on This device, a full path or ~/…"),
		pattern: described(str({ min: 1, max: 200 }), "A glob on the file's name, *.pdf."),
		settleSeconds: opt(int({ min: 0, max: 600 })),
		sibling: opt(Sibling),
	}),
]);

/** When it runs, as the tools take it (see `When`). */
type When = Static<typeof When>;

/** `when` as an automation's source. */
function sourceOf(when: When): Source {
	switch (when.kind) {
		case "once":
			return { kind: "schedule", times: { kind: "once", at: when.at, timeZone: when.timeZone ?? COMPUTER } };
		case "rule":
			return { kind: "schedule", times: { kind: "repeat", rule: when.rule } };
		case "webhook":
			return { kind: "webhook", auth: when.auth ?? "token", events: when.events ?? [] };
		case "file": {
			const { folder, pattern, settleSeconds = 8, sibling } = when;
			return { kind: "file", folder, pattern, settleSeconds, ...(sibling === undefined ? {} : { sibling }) };
		}
		default:
			return { kind: "schedule", times: { kind: "repeat", rule: ruleOf(repeatOf(when), Date.now()) } };
	}
}

/** A friendly repeating schedule in the form's terms. */
function repeatOf(when: Extract<When, { kind: "daily" | "weekdays" | "weekly" | "interval" }>): SimpleRepeat {
	const timeZone = ("timeZone" in when ? when.timeZone : undefined) ?? COMPUTER;
	switch (when.kind) {
		case "daily":
			return { every: "day", time: when.time, timeZone };
		case "weekdays":
			return { every: "weekday", time: when.time, timeZone };
		case "weekly":
			return { every: "week", days: when.days, time: when.time, timeZone };
		case "interval":
			return { every: "minutes", count: when.minutes };
	}
}

/** What `make` and `change` may set besides `when` and `prompt`. */
const OPTIONS = {
	description: opt(str({ max: 2_000 })),
	session: opt(
		described(
			oneOf("new", "one"),
			"new: a session per run; one: one session woken each time, which is your own session for an automation living in it.",
		),
	),
	tools: opt(
		described(
			oneOf("all", "read"),
			"What a run's agent may do: its normal tools, or only read files and documents. Webhooks and files default to " +
				"read, as their events come from outside.",
		),
	),
	model: opt(
		described(
			union([ModelChoice, nul()]),
			"For its own sessions; null: the place's default. A routine check needs no large model.",
		),
	),
	location: opt(described(union([LocationInput, nul()]), "The folder its own sessions work in; null: the place's.")),
	title: opt(described(str({ max: 200 }), "Its sessions' name, with the prompt's variables.")),
	limits: opt(
		obj({
			perHour: opt(described(int({ min: 1, max: 600 }), "Most runs an hour from webhooks or files (12).")),
			catchUpHours: opt(described(int({ min: 0, max: 168 }), "How late a missed time still runs (6).")),
		}),
	),
};

/** What a make or a change answers: how the automation stands. */
const Standing = obj({
	automation: AutomationId,
	enabled: bool(),
	/** What a person still has to do, or why it is off (`""`: nothing). */
	note: str(),
	/** Its next times, as its zone writes them. */
	next: arr(str()),
	/** The zone of its times, now. */
	timeZone: str(),
	/** Its times follow this computer's time zone: they move along when that changes. */
	followsComputer: bool(),
	webhookPath: opt(str()),
});

/** `make`: an automation in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes an automation: \`when\` something happens, an agent runs \`prompt\`. Without \`workspace\` it lives in ` +
			`your session and wakes this session (\`session: "one"\`); with \`session: "new"\` each run gets a new session ` +
			`beside yours. In a place (${WORKSPACE_FROM}) it starts sessions there. If your role doesn't let you start ` +
			"sessions there it is made switched off, and a person who may switches it on: tell them (`note`). A " +
			"webhook's secret is never shown to you: a person makes it on the automation's page. Tell the person the next " +
			`time with its zone. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			when: When,
			prompt: described(str({ min: 1, max: PROMPT_MAX }), "The whole instructions of a run."),
			...OPTIONS,
		}),
		structuredOutputSchema: Standing,
		execute: async ({ workspace, name, when, prompt, ...options }, _api, context) => {
			const source = sourceOf(when);
			const inSession = workspace === undefined || workspace === here.info.value.workspace;
			const settings = {
				description: options.description ?? "",
				source,
				prompt,
				limits: { ...FIRST_LIMITS, ...given(options.limits) },
				target: {
					session: options.session ?? (inSession ? ("one" as const) : ("new" as const)),
					model: options.model ?? null,
					tools: options.tools ?? (source.kind === "schedule" ? ("all" as const) : ("read" as const)),
					title: options.title ?? "",
					location: options.location ?? null,
				},
			};
			return answered(
				await chord(async (ctx) => {
					const automation = await makeAsAgents(
						here,
						workspace,
						AutomationKind,
						{ name, input: { settings } },
						ctx,
					);
					return standing(automation, ctx);
				}, context),
			);
		},
	});
}

/** The fields of `values` that were given. */
function given<T extends object>(values: T | undefined): { [K in keyof T]?: NonNullable<T[K]> } {
	return Object.fromEntries(Object.entries(values ?? {}).filter(([, value]) => value !== undefined)) as never;
}

/** The zone of the computer Pi runs on, now: this worker's own may be another machine's, or an old one. */
async function clockZone(ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	return (await until((await ctx.get(ComputerClock, {})).timeZone, (zone) => zone !== "", ctx)) as string;
}

/** How automation `automation` stands, for the agent to tell the person. */
async function standing(automation: AutomationId, ctx: Ctx<PiRoamPrincipal>) {
	const held = await getThingWith(AutomationKind, automation, "read", ctx);
	const status = held.status.value;
	const enabled = held.enabled.value;
	const { source } = held.settings.value;
	const times = source.kind === "schedule" ? source.times : undefined;
	const here = await clockZone(ctx);
	const schedule = times === undefined ? undefined : readSchedule(times, here);
	const timeZone = schedule?.timeZone ?? "";
	// Its own next time first: a time of today that ran already, before the zone changed, doesn't come again.
	const from = Math.max(Date.now(), status.nextAt - 1);
	const notes: string[] = [];
	if (status.off === "approval")
		notes.push("It is off: starting sessions there needs a person. Ask them to open it and switch it on.");
	else if (status.off === "failures") notes.push("It is off after 3 failed runs in a row.");
	else if (status.off === "finished") notes.push("It is finished: its time has passed.");
	if (status.paused) notes.push("All automations are paused by a person: nothing runs until they turn that off.");
	if (source.kind === "webhook" && source.auth !== "none" && status.secretHint === "")
		notes.push(
			"Its webhook has no secret yet: a person makes one on the automation's page and gives it to the sender.",
		);
	return {
		automation,
		enabled,
		note: notes.join(" "),
		next: times === undefined ? [] : nextTimes(times, from, 3, here).map((at) => zoned(at, timeZone)),
		timeZone,
		followsComputer: schedule?.follows ?? false,
		...(status.hookPath === "" ? {} : { webhookPath: status.hookPath }),
	};
}

/** `at` in `timeZone`, in words an agent can pass on: `Tue 22 Dec 2026, 09:00 (Asia/Jakarta)`. */
function zoned(at: number, timeZone: string): string {
	const text = new Intl.DateTimeFormat("en-GB", {
		timeZone,
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	}).format(at);
	return `${text} (${timeZone})`;
}

/** `read`: an automation's settings and how it stands. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads an automation's settings, whether it is on and its next times (${FROM}).`,
		parameters: obj({ automation: AutomationId }),
		structuredOutputSchema: obj({ settings: Settings, standing: Standing }),
		replay: "safe",
		execute: async ({ automation }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(AutomationKind, automation, "read", ctx);
					return { settings: held.settings.value, standing: await standing(automation, ctx) };
				}, context),
			),
	});
}

/** `change`: the settings given replace theirs. */
function change() {
	return defineTool({
		name: "change",
		description:
			`Changes an automation you may edit (${FROM}): only the fields you give. Its runs then act with your rights; ` +
			"where those don't reach, it is switched off for a person to switch on.",
		parameters: obj({
			automation: AutomationId,
			when: opt(When),
			prompt: opt(str({ min: 1, max: PROMPT_MAX })),
			...OPTIONS,
		}),
		structuredOutputSchema: Standing,
		execute: async ({ automation, when, prompt, description, limits, ...target }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(AutomationKind, automation, "edit", ctx);
					const now = held.settings.value;
					const asked: SettingsChange = {
						...(description === undefined ? {} : { description }),
						...(when === undefined ? {} : { source: sourceOf(when) }),
						...(prompt === undefined ? {} : { prompt }),
						...(limits === undefined ? {} : { limits: { ...now.limits, ...given(limits) } }),
						...(Object.keys(target).length === 0 ? {} : { target: { ...now.target, ...target } }),
					};
					await held.change(asked, ctx);
					return standing(automation, ctx);
				}, context),
			),
	});
}

/** `switch`: on or off. */
function switchTool() {
	return defineTool({
		name: "switch",
		description: `Switches an automation you may edit on or off (${FROM}). On, its runs act with your rights.`,
		parameters: obj({ automation: AutomationId, on: bool() }),
		structuredOutputSchema: Standing,
		execute: async ({ automation, on }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					await (await getThingWith(AutomationKind, automation, "edit", ctx)).switchOn({ on }, ctx);
					return standing(automation, ctx);
				}, context),
			),
	});
}

/** `run`: one run now. */
function run() {
	return defineTool({
		name: "run",
		description:
			`Runs an automation you may edit once now (${FROM}), also while it is off, past its limits: a webhook or file ` +
			"one with a sample event (`payload` replaces its data; for a file `{ path }`). Answers the run; its session " +
			`shows in runs once it started. One that wakes your own session runs after this run ends.`,
		parameters: obj({ automation: AutomationId, payload: opt(unknown()) }),
		structuredOutputSchema: RunRow,
		execute: async ({ automation, ...args }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(AutomationKind, automation, "edit", ctx)).runNow(args, ctx),
					context,
				),
			),
	});
}

/** `runs`: the newest runs, of one automation or of all in reach. */
function runs(here: SessionObjects["here"]) {
	return defineTool({
		name: "runs",
		description:
			`Lists the newest runs of an automation (${FROM}), or of all you can read without \`automation\`: when, what ` +
			"started it, how it ended (`outcome`: `done` its agent answered, `failed`, `stopped`, `running`, `waiting` for " +
			"its busy session, `skipped`, `refused`, `ignored` an event that rightly started nothing, `started` or `lost` " +
			"nobody knows), why (`reason`, `error`) and its session. Use it to check whether one worked.",
		parameters: obj({
			automation: opt(AutomationId),
			limit: opt(described(int({ min: 1, max: 100 }), "Most runs (20).")),
		}),
		structuredOutputSchema: obj({ runs: arr(ToldRun) }),
		replay: "safe",
		execute: async ({ automation, limit = 20 }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const wanted = automation === undefined ? await inReach(here.info.value.workspace, ctx) : [automation];
					const lists = await Promise.all(wanted.map((each) => newestRuns(each, limit, ctx)));
					return {
						runs: lists
							.flat()
							.sort((one, other) => other.at - one.at)
							.slice(0, limit),
					};
				}, context),
			),
	});
}

/** The automations at and above `workspace` that the agents there may read. */
async function inReach(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<AutomationId[]> {
	const things = await ctx.get(ThingsList, { workspace, kind: AutomationKind.name, from: "" });
	const listed = await things.list.watch(ctx);
	await listed.stop();
	return listed.value.rows.flatMap((row) => (row.ticks.includes("read") ? [idOf(AutomationKind, row)!] : []));
}

/** A run as agents read it: how it ended, without what came out, which may repeat text from an outside event. */
const ToldRun = obj({
	automation: AutomationId,
	name: str(),
	run: str(),
	at: described(int(), "When it started, or the time that was skipped (epoch ms)."),
	source: RunSource,
	byHand: bool(),
	outcome: oneOf(...OUTCOMES),
	reason: str(),
	error: str(),
	summary: str(),
	endedAt: described(int(), "When it ended (epoch ms; 0: it hasn't, or nobody knows)."),
	session: str(),
});

/** Automation `automation`'s newest runs, at most `limit`. */
async function newestRuns(automation: AutomationId, limit: number, ctx: Ctx<PiRoamPrincipal>) {
	const held = await getThingWith(AutomationKind, automation, "read", ctx);
	const name = held.name.value;
	const { runs } = await held.log({ limit }, ctx);
	return runs.map(({ line: _line, dueAt: _dueAt, conversation: _conversation, entry: _entry, ...run }) => ({
		...run,
		name,
	}));
}

/** `times`: the next times of a schedule, before or without making it. */
function times() {
	return defineTool({
		name: "times",
		description:
			"Previews the next times a schedule gives (`when`: nothing is made), or an automation's own " +
			`(${FROM}). Check a calendar rule or a time zone with it before you make or change one.`,
		parameters: obj({ when: opt(When), automation: opt(AutomationId), count: opt(int({ min: 1, max: 20 })) }),
		structuredOutputSchema: obj({ next: arr(str()), timeZone: str(), problem: str() }),
		replay: "safe",
		execute: async ({ automation, when, count = 5 }, _api, context) => {
			const source =
				when !== undefined
					? sourceOf(when)
					: automation === undefined
						? undefined
						: await chord(
								async (ctx) =>
									(await getThingWith(AutomationKind, automation, "read", ctx)).settings.value.source,
								context,
							);
			if (source?.kind !== "schedule")
				return answered({
					next: [],
					timeZone: "",
					problem: "give `when` as a schedule, or a scheduled `automation`",
				});
			try {
				const here = await chord(clockZone, context);
				const { timeZone } = readSchedule(source.times, here);
				const next = nextTimes(source.times, Date.now(), count, here).map((at) => zoned(at, timeZone));
				return answered({ next, timeZone, problem: next.length === 0 ? "it has no time left in the future" : "" });
			} catch (error) {
				if (!(error instanceof ScheduleError)) throw error;
				return answered({ next: [], timeZone: "", problem: error.message });
			}
		},
	});
}

/** The gate of runs that may only read (see the file's head), in every conversation. */
const READ_GATE = defineExtension({
	name: automationsPlugin.id("read-gate"),
	hooks: [
		hook(ToolTask, {
			beforeTool: async (call, api, context: Context) => {
				if (readsOnly(call.name)) return undefined;
				const run = (await api.snapshot(LiveDoc, api.conversationId, context))?.run;
				if (run === undefined) return undefined;
				if (!(await startedToRead(run.first, api, context))) return undefined;
				return {
					block:
						"This run was started by an automation that may only read: it runs no commands and changes nothing. Say what " +
						"you would do; a person's message here lifts this.",
				};
			},
		}),
	],
});

/**
 * Whether the run whose first entry is `first` was started, or joined while it ran, by an automation that may only
 * read: any of the inputs since then. A run from before its first entry was recorded has all its newest inputs read.
 */
async function startedToRead(
	first: EntryId | undefined,
	api: {
		entries(
			query: { minEntryId?: EntryId; order: "descending" },
			limit: number,
			cursor: undefined,
			context: Context,
		): Promise<{ items: readonly { readonly kind: string; readonly data?: unknown }[] }>;
	},
	context: Context,
): Promise<boolean> {
	const query = { order: "descending" as const, ...(first === undefined ? {} : { minEntryId: first }) };
	const { items } = await api.entries(query, 200, undefined, context);
	return items.some((entry) => {
		if (entry.kind !== RunEntry.kind) return false;
		// Written by this plugin's server alone, as `RunNote`.
		return (drawnInput(entry)?.data as RunNote | undefined)?.tools === "read";
	});
}
