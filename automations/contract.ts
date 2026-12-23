// The automation kind (`superdao.automations.automation`): when something happens (a time comes, a webhook is called, a
// file lands in a folder) an agent runs with a prompt, in a new session or in one woken each time. Read sees it, its
// next times and its runs; Edit (Editor) changes it, switches it and runs it now; a webhook's secret is a person's.
//
// An automation acts with the rights of whoever set it last (`actsAs`), checked again at each run, never with more. The
// Pi's one switches thing (`SwitchesKind`) pauses them all and imports ohmydsh's. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	Caller,
	EpochMs,
	editor,
	evolve,
	type IdOf,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type SessionId,
	type Static,
	str,
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Location, LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";

/** An automation's one view. */
export const AutomationView = automationsPlugin.view("automation");

/** The Automations page: the switches thing's one view, over every automation its reader may read. */
export const AutomationsView = automationsPlugin.view("page");

/** The app the page was before 0.4: its addresses lead on to the page (`app.tsx`). */
export const AutomationsApp = automationsPlugin.app("app");

/** The longest prompt, in characters. */
export const PROMPT_MAX = 50_000;

/**
 * When a schedule runs: once at a local time in a zone, or by an iCal rule (`DTSTART;TZID=…` and `RRULE`). One that
 * follows this computer's zone says `COMPUTER` for its zone, or has a rule naming none (`DTSTART:20261224T090000`).
 */
export const ScheduleTimes = union([
	obj({ kind: lit("once"), at: str({ max: 40 }), timeZone: str({ min: 1, max: 100 }) }),
	obj({ kind: lit("repeat"), rule: str({ min: 1, max: 2_000 }) }),
]);

/** How a webhook call proves it is genuine (`none`: only from this machine). */
export const WEBHOOK_AUTHS = ["token", "hmac-sha256", "standard-webhooks", "none"] as const;

/** How a webhook call proves it is genuine (see `WEBHOOK_AUTHS`). */
export type WebhookAuth = (typeof WEBHOOK_AUTHS)[number];

/** A condition on a JSON file beside a matched one: its field (dotted) equals a text. */
export const Sibling = obj({
	file: str({ min: 1, max: 200 }),
	field: str({ min: 1, max: 200 }),
	equals: str({ max: 500 }),
});

/**
 * What starts an automation. `composio` is only kept: an imported ohmydsh trigger whose events nothing receives here
 * yet, so it can't be switched on.
 */
export const Source = union([
	obj({ kind: lit("schedule"), times: ScheduleTimes }),
	obj({ kind: lit("webhook"), auth: oneOf(...WEBHOOK_AUTHS), events: arr(str({ min: 1, max: 100 }), { max: 50 }) }),
	obj({
		kind: lit("file"),
		/** A folder on This device, watched with those below it (`~` is its home). */
		folder: str({ min: 1, max: 1_000 }),
		/** A glob on the file's name. */
		pattern: str({ min: 1, max: 200 }),
		/** How long a file must be quiet before it counts as finished. */
		settleSeconds: int({ min: 0, max: 600 }),
		sibling: opt(Sibling),
	}),
	obj({ kind: lit("composio"), trigger: str({ max: 200 }), detail: opt(str({ max: 4_000 })) }),
]);

/** What starts an automation (see `Source`). */
export type Source = Static<typeof Source>;

/** A target's fields but its folder, which a request names as typed and the server places. */
const TARGET = {
	/** `new`: a session per run; `one`: one session woken each time (in a session: that session). */
	session: oneOf("new", "one"),
	/** The model and thinking level of its sessions (`null`: the place's default). */
	model: union([ModelChoice, nul()]),
	/** `read`: a run may read files, documents and docs, and nothing else, until a person writes to it. */
	tools: oneOf("all", "read"),
	/** The name of its sessions, with the prompt's variables (`""`: the automation's name). */
	title: str({ max: 200 }),
};

/** Where a run goes. */
export const Target = obj({ ...TARGET, location: union([Location, nul()]) });

/** Where a run goes (see `Target`). */
export type Target = Static<typeof Target>;

/** Where a run goes, as a request names it: its folder as typed. */
export const TargetInput = obj({ ...TARGET, location: union([LocationInput, nul()]) });

/** How often events may start it, how much of one the model reads, and how late a missed time still runs. */
export const Limits = obj({
	perHour: int({ min: 1, max: 600 }),
	gapSeconds: int({ min: 0, max: 86_400 }),
	eventChars: int({ min: 200, max: 100_000 }),
	/** A time missed while the Pi was off runs once if it was due at most this long ago. */
	catchUpHours: int({ min: 0, max: 168 }),
});

/** An automation's limits (see `Limits`). */
export type Limits = Static<typeof Limits>;

/** The limits a new automation starts with (ohmydsh's, and 6 hours for a missed time). */
export const FIRST_LIMITS: Limits = { perHour: 12, gapSeconds: 10, eventChars: 12_000, catchUpHours: 6 };

/** The rest of an automation's settings. */
const SETTINGS = {
	description: str({ max: 2_000 }),
	source: Source,
	/** The instructions, the only trusted text of a run; `{{event_fenced}}` and the other variables are filled in. */
	prompt: str({ min: 1, max: PROMPT_MAX }),
	limits: Limits,
};

/** An automation's settings as stored. */
export const Settings = obj({ ...SETTINGS, target: Target });

/** An automation's settings (see `Settings`). */
export type Settings = Static<typeof Settings>;

/** An automation's settings as a request names them. */
export const SettingsInput = obj({ ...SETTINGS, target: TargetInput });

/** An automation's settings as a request names them (see `SettingsInput`). */
export type SettingsInput = Static<typeof SettingsInput>;

/** A change of an automation's settings: each field given replaces its own, each left out is kept. */
export const SettingsChange = obj({
	description: opt(SETTINGS.description),
	source: opt(Source),
	target: opt(TargetInput),
	prompt: opt(SETTINGS.prompt),
	limits: opt(Limits),
});

/** A change of an automation's settings (see `SettingsChange`). */
export type SettingsChange = Static<typeof SettingsChange>;

/** Why an automation is off (`""`: a person or an agent switched it off, or it is on). */
export const OffReason = oneOf("", "failures", "finished", "approval", "imported");

/**
 * What a run came to: `pending`, on its way to its session; `delivered`, its prompt is in the session; `skipped` and
 * `rejected` (a webhook call that proved nothing), nothing ran, `reason` says why; `failed`, with `error`.
 */
export const RunStatus = oneOf("pending", "delivered", "skipped", "failed", "rejected");

/** What a run came to (see `RunStatus`). */
export type RunStatus = Static<typeof RunStatus>;

/** What started a run: its source, or a person or agent trying it. */
export const RunSource = oneOf("schedule", "webhook", "file", "composio");

/** An automation's id as a schema. */
export const AutomationId = str<AutomationId>();

/** One run of an automation, as its log keeps it: never an event's content. */
const RUN_FIELDS = {
	run: str({ min: 1, max: 200 }),
	at: EpochMs,
	source: RunSource,
	status: RunStatus,
	/** Why it didn't run (`duplicate`, `paused`, `rate-limited`, `missed`, `bad-token`, …), a code. */
	reason: str({ max: 100 }),
	/** One line saying what happened (`transcript.md in 2026-11-16`). */
	summary: str({ max: 300 }),
	bytes: int({ min: 0 }),
	/** The session it ran in (`""`: none). */
	session: str<SessionId>(),
	error: str({ max: 500 }),
	/** Started by hand (Run now), past the limits. */
	test: bool(),
};

/** One run of an automation, as its log keeps it. */
export const RunRow = obj(RUN_FIELDS);

/** One run of an automation (see `RunRow`). */
export type RunRow = Static<typeof RunRow>;

/**
 * How a run stands, one word, in the log (`LogRow`): `starting`, on its way to its session; `running`; `waiting`, its
 * session hasn't come to it for a while; `done`, `failed` and `stopped`, how its agent ended (a run that never reached
 * its session is `failed` too); `lost`, nobody can say any more; `started`, from before the log knew results;
 * `skipped` and `refused`, nothing ran; `ignored`, an event that rightly started nothing (repeated, filtered, off).
 */
export const OUTCOMES = [
	"starting",
	"running",
	"waiting",
	"done",
	"failed",
	"stopped",
	"lost",
	"started",
	"skipped",
	"refused",
	"ignored",
] as const;

/** How a run stands (see `OUTCOMES`). */
export type Outcome = (typeof OUTCOMES)[number];

const LOG_FIELDS = {
	automation: AutomationId,
	run: str({ min: 1, max: 200 }),
	/** When it is in the log and on the calendar: when it started, or for a time that was skipped, that time. */
	at: EpochMs,
	/** The time it was planned for (0: nothing planned it). */
	dueAt: EpochMs,
	source: RunSource,
	/** Started by hand (Run now). */
	byHand: bool(),
	outcome: oneOf(...OUTCOMES),
	/** Why, as a code: a skipped run's (`RunRow.reason`), or how its agent's work broke off (`model_error`, …). */
	reason: str({ max: 100 }),
	/** What went wrong, in the words it came with. */
	error: str({ max: 500 }),
	/** What started it, one line (`transcript.md in 2026-11-16`). */
	summary: str({ max: 300 }),
	/** What came out: the first line of the agent's answer, plain text (`""`: none, or not for this reader). */
	line: str({ max: 200 }),
	/** When it ended (0: it hasn't, or it isn't known). */
	endedAt: EpochMs,
	/** The session it ran in (`""`: none), and its message there (`""` and 0: not known yet). */
	session: str<SessionId>(),
	conversation: str({ max: 20 }),
	entry: int({ min: 0 }),
};

/** One run in the log over all automations: kept 90 days, never an event's content. */
export const LogRow = obj(LOG_FIELDS);

/** One run in the log (see `LogRow`). */
export type LogRow = Static<typeof LogRow>;

/** What a session says of a run it had: how it stands, and where its message is (`entry` 0: not placed yet). */
export const SaidRun = obj({
	outcome: LOG_FIELDS.outcome,
	reason: LOG_FIELDS.reason,
	error: LOG_FIELDS.error,
	line: LOG_FIELDS.line,
	endedAt: LOG_FIELDS.endedAt,
	conversation: LOG_FIELDS.conversation,
	entry: LOG_FIELDS.entry,
});

/** What a session says of a run (see `SaidRun`). */
export type SaidRun = Static<typeof SaidRun>;

/** How long the log keeps a run. */
export const KEPT_DAYS = 90;

/** An automation's newest run, as lists show it. */
export const LastRun = obj({
	run: str(),
	at: EpochMs,
	status: RunStatus,
	reason: str(),
	session: str<SessionId>(),
});

/** An automation's newest run (see `LastRun`). */
export type LastRun = Static<typeof LastRun>;

/** How an automation stands now. */
export const Status = obj({
	/** Its next time (0: none, or it is off). */
	nextAt: EpochMs,
	failures: int({ min: 0 }),
	off: OffReason,
	/** Whose rights its runs have: whoever set it last. */
	actsAs: Caller,
	/** The path its webhook answers at (`""`: no webhook). */
	hookPath: str(),
	/** A few characters of its webhook's secret (`""`: none made yet). */
	secretHint: str(),
	/** The session it wakes (`""`: none yet, or a new one each time). */
	session: str<SessionId>(),
	/** All automations are paused. */
	paused: bool(),
});

/** How an automation stands now (see `Status`). */
export type Status = Static<typeof Status>;

/** What a preview gives: the exact text the model would read, and the session's name. */
export const Preview = obj({ prompt: str(), title: str() });

const AutomationV1 = automationsPlugin.thing("automation", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ settings: SettingsInput, enabled: opt(bool()) }),
	state: {
		settings: Settings,
		enabled: bool(),
		status: Status,
		/** Its runs, the newest first, a page at a time. */
		runs: listOf(RunRow),
	},
	methods: {
		moreRuns: method(),
		/** Changes the settings given; whoever changes them is who its runs act as from then on. */
		change: method(SettingsChange),
		/** Switches it on (for whoever does: its runs act as them) or off. */
		switchOn: method(obj({ on: bool() })),
		/** Runs it once now with a sample event (`payload` replaces its data), past its limits; answers its run. */
		runNow: method(obj({ payload: opt(unknown()) }), RunRow),
		/** The text a run would send, for these settings changed so (none: as stored). */
		preview: method(obj({ change: opt(SettingsChange), payload: opt(unknown()) }), Preview),
		/** Makes the webhook's secret, or a new one in its place, and answers it: the only time it is shown. */
		newSecret: method(obj({}), obj({ secret: str() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["settings", "enabled", "status", "runs", "moreRuns", "preview"],
			atLeast: viewer,
		},
		edit: { label: messages.message("tickEdit"), gives: ["read", "change", "switchOn", "runNow"], atLeast: editor },
		secret: { label: messages.message("tickSecret"), for: "people", gives: ["read", "newSecret"], atLeast: editor },
	},
});

/** An automation (see the file's head). */
export const AutomationKind = AutomationV1.evolve((e) =>
	e
		/** Its newest runs in the log, how each ended with them; never what came out (`LogRow.line`). */
		.addMethod("log", obj({ limit: int({ min: 1, max: 100 }) }), obj({ runs: arr(LogRow) }))
		.changeTick("read", { gives: ["settings", "enabled", "status", "runs", "moreRuns", "preview", "log"] }),
);

/** An automation's id. */
export type AutomationId = IdOf<typeof AutomationV1>;

/** What an import did with one entry of ohmydsh: made here (off), here already, or left out, with why. */
export const ImportedRow = obj({
	name: str(),
	outcome: oneOf("made", "kept", "left-out"),
	/** What a person should know: the model it got, a folder that isn't there, why it was left out. */
	notes: arr(str()),
	automation: opt(AutomationId),
	/** Its next time once switched on (0: none). */
	nextAt: EpochMs,
	timeZone: str(),
});

/** What an import did with one entry (see `ImportedRow`). */
export type ImportedRow = Static<typeof ImportedRow>;

/** What an import did. */
export const ImportAnswer = obj({ rows: arr(ImportedRow), found: bool() });

const SwitchesV1 = automationsPlugin.thing("switches", {
	version: 1,
	state: { paused: bool() },
	methods: {
		pauseAll: method(obj({ paused: bool() })),
		/** Makes ohmydsh's schedules and triggers of this machine here, each off; ones imported before are kept. */
		importOhmydsh: method(obj({ workspace: WorkspaceId }), ImportAnswer),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["paused"], atLeast: viewer },
		pause: { label: messages.message("tickPause"), for: "people", gives: ["read", "pauseAll"], atLeast: editor },
		import: {
			label: messages.message("tickImport"),
			for: "people",
			gives: ["read", "importOhmydsh"],
			atLeast: admin,
		},
	},
	seed: { name: "Automations", input: {} },
});

/** The switches over every automation of a Pi: one, seeded in it. */
export const SwitchesKind = SwitchesV1.evolve((e) =>
	/** `follow`: times of day follow this computer's time zone from now on, instead of keeping ohmydsh's. */
	e.args("importOhmydsh", obj({ workspace: WorkspaceId, follow: opt(bool()) })),
);

/** One automation in the app's list. */
export const ListedAutomation = obj({
	automation: AutomationId,
	workspace: WorkspaceId,
	name: str(),
	enabled: bool(),
	off: OffReason,
	source: Source,
	nextAt: EpochMs,
	/** Its newest run (`null`: none yet). */
	last: union([LastRun, nul()]),
	mayEdit: bool(),
});

/** One automation in the app's list (see `ListedAutomation`). */
export type ListedAutomation = Static<typeof ListedAutomation>;

/** The next times of a schedule, or why it can't be read. */
export const TimesAnswer = union([
	obj({ kind: lit("times"), timeZone: str(), times: arr(EpochMs) }),
	obj({ kind: lit("unreadable"), why: str() }),
]);

/** From how many runs on a day an automation is one line of it: more than this. */
export const SINGLE = 6;

/** A time a schedule will start a run at. */
export const Planned = obj({ automation: AutomationId, at: EpochMs });

/** A time a schedule will start a run at (see `Planned`). */
export type Planned = Static<typeof Planned>;

/** An automation with more than `SINGLE` runs on a day, as one line: how many ended how, and how many are to come. */
export const Many = obj({
	automation: AutomationId,
	done: int(),
	failed: int(),
	/** Without an end yet. */
	running: int(),
	/** Skipped or refused. */
	skipped: int(),
	/** Stopped, or nobody knows. */
	other: int(),
	planned: int(),
});

/** An automation's many runs of a day, as one line (see `Many`). */
export type Many = Static<typeof Many>;

/** A date as the reader's clock shows it, `2026-12-22`. */
const DateText = str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

/** The runs and planned times of one day, in the order of their times. */
export const Day = obj({ date: DateText, runs: arr(LogRow), planned: arr(Planned), many: arr(Many) });

/** The runs and planned times of one day (see `Day`). */
export type Day = Static<typeof Day>;

/** Which runs a log shows. */
export const LogFilter = obj({
	/** Of one automation: every run on its own. */
	automation: opt(AutomationId),
	/** `skipped`: skipped or refused. */
	outcome: opt(oneOf("failed", "skipped")),
	/** What started them; `hand`: a person or an agent, trying it. */
	from: opt(oneOf("schedule", "webhook", "file", "hand")),
	/** Of one day. */
	date: opt(DateText),
	/** Also events that rightly started nothing: an automation's own page. */
	ignored: opt(bool()),
});

/** Which runs a log shows (see `LogFilter`). */
export type LogFilter = Static<typeof LogFilter>;

/** A part of the log, the newest day first; a day may go on in the next part. */
export const LogPart = obj({
	days: arr(Day),
	/** Where it goes on (`""`: nowhere). */
	next: str(),
	/** How many runs that fit the filter's other parts failed, and how many were skipped or refused. */
	failed: int(),
	skipped: int(),
});

/** A part of the log (see `LogPart`). */
export type LogPart = Static<typeof LogPart>;

/** The most days asked for at once: a month's six weeks. */
export const DAYS_MAX = 42;

/** The calendar's days, and how far it reaches: runs are kept from `from` on, times planned until `until`. */
export const CalendarDays = obj({ days: arr(Day), from: EpochMs, until: EpochMs });

/** What the page's head and the list's bars say. */
export const Summary = obj({
	/** Failed in the last 24 hours. */
	failed: int(),
	/** What runs next, but for those that run many times a day. */
	next: union([Planned, nul()]),
	/** How each automation's last runs went, the newest last. */
	recent: arr(obj({ automation: AutomationId, outcomes: arr(oneOf(...OUTCOMES)) })),
});

/** What the page's head and the list's bars say (see `Summary`). */
export type Summary = Static<typeof Summary>;

/** Where a run's message is in its session. */
export const RunPlace = obj({ session: str<SessionId>(), conversation: str({ max: 20 }), entry: int({ min: 1 }) });

/** The name of a time zone. */
const TimeZone = str({ min: 1, max: 100 });

const MineV1 = automationsPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: arr(ListedAutomation), paused: bool() },
	methods: {
		/** The next times of a schedule, made or not. */
		times: method(obj({ times: ScheduleTimes, count: int({ min: 1, max: 20 }) }), TimesAnswer),
	},
});

/** Every automation the person holding it may read, wherever it lives, live, and all their runs. */
export const MyAutomations = evolve(MineV1, (e) =>
	e
		/** Goes up with each change of the log: what was asked of it is then old. */
		.addState("changed", int())
		/** A part of the log, by the days of `timeZone`; `after` a part's `next`. */
		.addMethod("runs", obj({ filter: LogFilter, timeZone: TimeZone, after: opt(str()) }), LogPart)
		/** `count` days from `from` on: what ran and what is planned. */
		.addMethod(
			"days",
			obj({ from: DateText, count: int({ min: 1, max: DAYS_MAX }), timeZone: TimeZone }),
			CalendarDays,
		)
		.addMethod("summary", obj({}), Summary)
		/** Where a run's message is; `null`: its session doesn't say. */
		.addMethod("place", obj({ automation: AutomationId, run: str({ max: 200 }) }), union([RunPlace, nul()])),
);

/** The clock schedules follow: the zone the computer Pi runs on is in now, live. */
export const ComputerClock = automationsPlugin.remote("clock", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { timeZone: str() },
});

/** What the transcript shows of a run's message, beside its text. */
export type RunNote = {
	readonly automation: AutomationId;
	readonly name: string;
	readonly run: string;
	readonly source: RunRow["source"];
	/** Why it ran, one line. */
	readonly why: string;
	readonly at: number;
	/** The tools its run may use (`Target.tools`): what the worker's gate reads. */
	readonly tools: "all" | "read";
	readonly test: boolean;
};

/** The message an automation places in a session. */
export const RunEntry = automationsPlugin.entry<RunNote>("run");
