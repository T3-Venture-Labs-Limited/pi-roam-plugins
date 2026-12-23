// Everything automations keep on the server (`AutomationsStore`): each automation's settings and state, its runs, the
// messages of runs on their way, the events it saw and the files it knows. It checks no caller: the things layer admits
// them, and `access.ts` judges a run's rights.
//
// A run starts here, in one commit: the event is checked (seen before, off, paused, filtered, past a limit), logged, and
// with a `pending` run its message is kept. Whatever delivers it (`deliver.ts`) follows `pending`, so a stop between
// the two loses nothing and starts nothing twice. A schedule's run is named by its time (`due-<ms>`), and the commit
// that starts it moves `nextAt` on, so one time never starts two.
//
// The store knows which zone the computer was in when it wrote the next times (`Clock`). Whatever reads or writes one
// first looks at the zone it is in now; where that changed, the same commit gives every schedule that follows the
// computer its next time anew: the same date and time on the clock, in the new zone (`onClock`).

import {
	and,
	arr,
	bool,
	Caller,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	gte,
	inArray,
	int,
	json,
	lt,
	method,
	NO_TIME,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type SessionId,
	type Static,
	str,
	type Tx,
	union,
	unknown,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { computerZone } from "./clock.ts";
import {
	AutomationId,
	Day,
	KEPT_DAYS,
	LastRun,
	LogFilter,
	LogPart,
	LogRow,
	OffReason,
	type RunNote,
	RunRow,
	type RunSource,
	RunStatus,
	SaidRun,
	Settings,
	Summary,
} from "./contract.ts";
import { GLOBAL_PER_HOUR, HOUR_MS, MAX_FAILURES, rateDecision } from "./engine/limits.ts";
import { renderPrompt, renderTitle, type TriggerEvent } from "./engine/prompt.ts";
import { type ReadSchedule, readSchedule, zonedText } from "./engine/schedule.ts";
import { calendarDays, type LogSource, logPart, shownRow, summaryOf } from "./log-read.ts";
import { KEPT_CALLS, Log, logRowOf, logWrites, OPEN } from "./log-store.ts";
import { automationsPlugin } from "./plugin.ts";

/** A model choice, or none. */
const ModelOrNull = union([ModelChoice, nul()]);

/** An automation as stored. */
export const StoredAutomation = obj({
	automation: AutomationId,
	settings: Settings,
	enabled: bool(),
	off: OffReason,
	failures: int({ min: 0 }),
	nextAt: EpochMs,
	actsAs: Caller,
	/** Its webhook secret in `Secrets` (`""`: none), and a few characters of it. */
	secret: str(),
	secretHint: str(),
	/** The session it wakes, once made (`""`: none). */
	session: str<SessionId>(),
	/** The model that session was last given by this automation. */
	sessionModel: ModelOrNull,
	/** The folder and pattern whose files there were taken as known. */
	baseline: str(),
	/** Raised by each change of what a watcher or the timer reads of it. */
	revision: int(),
	/** Its newest run, for lists. */
	last: union([LastRun, nul()]),
});

/** An automation as stored (see `StoredAutomation`). */
export type StoredAutomation = Static<typeof StoredAutomation>;

/** A run on its way to its session: its row, its message, and when its session's make began (0: not yet). */
export const PendingRun = obj({ automation: AutomationId, row: RunRow, making: EpochMs });

/** A run on its way (see `PendingRun`). */
export type PendingRun = Static<typeof PendingRun>;

/** A run's message: its text, its session's name, and what the transcript shows of it. */
const Message = obj({ text: str(), title: str(), note: unknown() });

/** A run in the log without an end, and the session to ask about it; `failed`: its delivery failed on its time. */
const OpenRun = obj({ automation: AutomationId, run: str(), session: str<SessionId>(), failed: bool() });

/** An event to start a run for, as `engine/prompt.ts` takes it: JSON of the plugin's own code. */
const Event = unknown();

/** Every automation's data, keyed by the automation's thing id (see the file's head). */
export const AutomationsStore = automationsPlugin.local("store", {
	version: 3,
	params: {},
	members: {
		automations: queries(StoredAutomation, {
			one: obj({ automation: AutomationId }),
			all: obj({}),
			/** Those of a source that are on, the ones due first first. */
			working: obj({ source: str<Settings["source"]["kind"]>() }),
		}),
		/** Every automation is paused. */
		paused: bool(),
		pause: method(obj({ paused: bool() })),
		/** The computer's zone as last looked at, the one the next times are written for (`""`: not looked at yet). */
		timeZone: str(),
		/** Looks at the computer's zone, and where it changed, moves what follows it (see the file's head). */
		lookAtClock: method(),
		/** An automation's runs, the newest first. */
		runs: queries(RunRow, { of: obj({ automation: AutomationId }) }),
		/** Every run on its way, the oldest first. */
		pending: queries(PendingRun, { all: obj({}) }),
		/** The files an automation knows (they never start it), by their real path. */
		files: queries(obj({ path: str() }), { of: obj({ automation: AutomationId }) }),
		/** Writes a new automation. */
		create: method(
			obj({
				automation: AutomationId,
				settings: Settings,
				enabled: bool(),
				off: OffReason,
				actsAs: Caller,
			}),
		),
		/** Writes changed settings, set by `actsAs`. */
		change: method(obj({ automation: AutomationId, settings: Settings, actsAs: Caller })),
		/** Switches it on (its failures forgotten, for `actsAs`) or off with why. */
		switchOn: method(obj({ automation: AutomationId, on: bool(), off: OffReason, actsAs: opt(Caller) })),
		keepSecret: method(obj({ automation: AutomationId, token: str(), hint: str() })),
		/**
		 * Starts a run for an event, or says why not (see the file's head); with `quiet` an event held back for now (a
		 * limit, a pause) leaves no row: it is tried again. `null`: no such automation.
		 */
		start: method(
			obj({ automation: AutomationId, name: str(), event: Event, test: bool(), quiet: bool() }),
			union([RunRow, nul()]),
		),
		/** Starts a schedule's run for its newest due time, or logs why not; its next time is written. */
		startDue: method(obj({ automation: AutomationId, name: str() }), union([RunRow, nul()])),
		/** Logs a webhook call that proved nothing. */
		rejected: method(obj({ automation: AutomationId, summary: str(), bytes: int(), reason: str() })),
		message: method(obj({ automation: AutomationId, run: str() }), union([Message, nul()])),
		/** A run's session is about to be made: what finds it again after a stop right there. */
		making: method(obj({ automation: AutomationId, run: str() })),
		/** A run goes to `session`; with `keep` later runs too, on `model`. */
		goesTo: method(
			obj({ automation: AutomationId, run: str(), session: str<SessionId>(), keep: bool(), model: ModelOrNull }),
		),
		/** Whether a run went to session `session` already. */
		knows: method(obj({ session: str<SessionId>() }), bool()),
		/** Ends a run; three failures in a row switch its automation off. */
		settle: method(
			obj({ automation: AutomationId, run: str(), status: RunStatus, reason: str(), error: str() }),
			obj({ off: bool() }),
		),
		/** Goes up with each change of the log. */
		changed: int(),
		/** Copies what the log lacks of the engine's runs (`log-store.ts`). Safe to repeat. */
		mendLog: method(),
		/** A part of the log of the automations in `of` (`log-read.ts`). */
		logPart: method(obj({ of: arr(AutomationId), filter: LogFilter, timeZone: str(), after: opt(str()) }), LogPart),
		/** The calendar's days of the automations in `of`. */
		calendar: method(obj({ of: arr(AutomationId), from: str(), count: int(), timeZone: str() }), arr(Day)),
		summary: method(obj({ of: arr(AutomationId) }), Summary),
		/** A run in the log. */
		logged: method(obj({ automation: AutomationId, run: str() }), union([LogRow, nul()])),
		/** What session `session` says of a run; `false`: it isn't its to say, or its end is known. */
		said: method(obj({ automation: AutomationId, run: str(), session: str<SessionId>(), said: SaidRun }), bool()),
		/**
		 * Runs without an end from before `before`: those that run, and of those that wait or whose delivery failed since
		 * `failed` the ones whose session wasn't asked since `asked`.
		 */
		openRuns: method(obj({ before: EpochMs, asked: EpochMs, failed: EpochMs }), arr(OpenRun)),
		/** Drops runs of the log from before `before`, a few at a time; answers how many went. */
		tidyLog: method(obj({ before: EpochMs }), int()),
		/** A run's session was asked just now. */
		asked: method(obj({ automation: AutomationId, run: str() })),
		knowFiles: method(obj({ automation: AutomationId, paths: arr(str()), baseline: opt(str()) })),
		/** Removes everything of an automation. Safe to repeat. */
		clear: method(obj({ automation: AutomationId })),
	},
});

const Automations = automationsPlugin.table("automations", {
	version: 1,
	columns: {
		automation: AutomationId,
		settings: json(Settings, { version: 1 }),
		/** Its source's kind (`settings.source.kind`), for the timer's and the watchers' lists. */
		source: str<Settings["source"]["kind"]>(),
		enabled: bool(),
		off: str<Static<typeof OffReason>>(),
		failures: int(),
		nextAt: EpochMs,
		actsAs: json(Caller, { version: 1 }),
		secret: str(),
		secretHint: str(),
		session: str<SessionId>(),
		sessionModel: json(ModelOrNull, { version: 1 }),
		baseline: str(),
		revision: int(),
		last: json(union([LastRun, nul()]), { version: 1 }),
	},
	key: ["automation"],
	indexes: { working: ["source", "enabled", "nextAt"] },
});

const Runs = automationsPlugin.table("runs", {
	version: 1,
	columns: {
		automation: AutomationId,
		run: str(),
		at: EpochMs,
		source: str<Static<typeof RunSource>>(),
		status: str<RunStatus>(),
		reason: str(),
		summary: str(),
		bytes: int(),
		session: str<SessionId>(),
		error: str(),
		test: bool(),
		/** Counts against the hourly limits: an event's run that went ahead. */
		counted: bool(),
		making: EpochMs,
	},
	key: ["automation", "run"],
	indexes: {
		newest: ["automation", "at"],
		status: ["status", "at"],
		counted: ["counted", "at"],
		of_counted: ["automation", "counted", "at"],
		session: ["session"],
	},
});

/** The messages of runs on their way: an event's content is kept only until its run is delivered. */
const Messages = automationsPlugin.table("messages", {
	version: 1,
	columns: {
		automation: AutomationId,
		run: str(),
		text: str(),
		title: str(),
		note: json(unknown(), { version: 1 }),
	},
	key: ["automation", "run"],
});

const Seen = automationsPlugin.table("seen", {
	version: 1,
	columns: { automation: AutomationId, event: str(), at: EpochMs },
	key: ["automation", "event"],
	indexes: { newest: ["automation", "at"] },
});

const Files = automationsPlugin.table("files", {
	version: 1,
	columns: { automation: AutomationId, path: str(), at: EpochMs },
	key: ["automation", "path"],
	indexes: { newest: ["automation", "at"] },
});

/** Switches over all automations, by name. */
const Flags = automationsPlugin.table("flags", { version: 1, columns: { flag: str(), on: bool() }, key: ["flag"] });

/** The computer's clock as the next times were written for it: one row. */
const Clock = automationsPlugin.table("clock", {
	version: 1,
	columns: { clock: str(), timeZone: str() },
	key: ["clock"],
});

/** The one row of `Clock`. */
const THIS = "computer";

/** How many schedules a change of zone moves at a time. */
const MOVED_AT_ONCE = 1_000;

/** The flag pausing every automation. */
const PAUSED = "paused";

/** How many runs, seen events and known files an automation keeps: the oldest go. */
const KEPT_RUNS = 500;
const KEPT_EVENTS = 2_000;
const KEPT_FILES = 20_000;

/** How many old runs of the log go in one step. */
const TIDIED_AT_ONCE = 500;

/** The columns of a run's row as it is shown. */
const RUN_COLUMNS = [
	"run",
	"at",
	"source",
	"status",
	"reason",
	"summary",
	"bytes",
	"session",
	"error",
	"test",
] as const;

/** Every column of an automation's row. */
const STORED_COLUMNS = [
	"automation",
	"settings",
	"enabled",
	"off",
	"failures",
	"nextAt",
	"actsAs",
	"secret",
	"secretHint",
	"session",
	"sessionModel",
	"baseline",
	"revision",
	"last",
] as const;

/** Serves `AutomationsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AutomationsStore, (_params, self) => {
		const automations = self.table(Automations);
		const runs = self.table(Runs);
		const messages = self.table(Messages);
		const seen = self.table(Seen);
		const files = self.table(Files);
		const flags = self.table(Flags);
		const clock = self.table(Clock);
		const logTable = self.table(Log);
		const runLog = logWrites(logTable);

		/** Logs `row` of `automation` and drops its oldest past `KEPT_RUNS`. */
		const log = async (tx: Tx, automation: AutomationId, row: RunRow, counted = false) => {
			tx.put(runs, { ...row, automation, counted, making: NO_TIME });
			await runLog.write(tx, logRowOf(automation, row));
			tx.update(automations, { automation }, { last: lastOf(row) });
			const old = await tx.page(
				runs,
				// Index `newest`: the automation fixed, the oldest first.
				query(Runs)
					.where((r) => eq(r.automation, automation))
					.orderBy((r) => r.at, "asc"),
				KEPT_RUNS,
			);
			if (old.items.length === KEPT_RUNS) {
				const first = old.items[0]!;
				if (first.status !== "pending") tx.delete(runs, { automation, run: first.run });
			}
			return row;
		};
		/** Marks `event` as seen and drops the oldest past `KEPT_EVENTS`. */
		const see = async (tx: Tx, automation: AutomationId, event: string, now: EpochMs) => {
			tx.put(seen, { automation, event, at: now });
			const old = await tx.page(
				seen,
				query(Seen)
					.where((r) => eq(r.automation, automation))
					.orderBy((r) => r.at, "asc"),
				KEPT_EVENTS,
			);
			if (old.items.length === KEPT_EVENTS) tx.delete(seen, { automation, event: old.items[0]!.event });
		};
		/** Starts run `run` for `event`: logged as pending with its message. */
		const pend = async (
			tx: Tx,
			row: { readonly automation: AutomationId; readonly settings: Settings },
			name: string,
			event: TriggerEvent,
			run: RunRow,
			counted: boolean,
		) => {
			const input = {
				automation: { name, prompt: row.settings.prompt, maxEventChars: row.settings.limits.eventChars },
				event,
			};
			const note: RunNote = {
				automation: row.automation,
				name,
				run: run.run,
				source: run.source,
				why: run.summary,
				at: run.at,
				tools: row.settings.target.tools,
				test: run.test,
			};
			tx.put(messages, {
				automation: row.automation,
				run: run.run,
				text: renderPrompt(input),
				title: renderTitle(row.settings.target.title, input),
				note,
			});
			return log(tx, row.automation, run, counted);
		};
		type Change = Partial<Omit<StoredAutomation, "automation">> & { readonly source?: Settings["source"]["kind"] };
		const update = (
			automation: AutomationId,
			ctx: Ctx<PiRoamPrincipal>,
			change: (row: StoredAutomation, tx: Tx) => Change | Promise<Change>,
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(automations, { automation });
				if (row !== undefined) tx.update(automations, { automation }, await change(row, tx));
				return null;
			}, ctx);

		/** The zone the computer is in; where it changed since the last look, everything that follows it is moved first. */
		const onClock = async (tx: Tx): Promise<string> => {
			const before = (await tx.get(clock, { clock: THIS }))?.timeZone;
			const zone = computerZone(before);
			if (zone === before) return zone;
			tx.put(clock, { clock: THIS, timeZone: zone });
			// Before the first look nothing followed the computer.
			if (before === undefined) return zone;
			for (let last = "" as AutomationId; ; ) {
				const { items } = await tx.page(
					automations,
					// The key's order.
					query(Automations)
						.where((r) => gt(r.automation, last))
						.orderBy((r) => r.automation, "asc"),
					MOVED_AT_ONCE,
				);
				for (const { automation, settings, nextAt } of items) {
					last = automation;
					if (settings.source.kind !== "schedule" || nextAt === NO_TIME) continue;
					const schedule = readSchedule(settings.source.times, zone);
					if (!schedule.follows) continue;
					const next = schedule.moved(nextAt, before);
					tx.update(automations, { automation }, next === undefined ? FINISHED : { nextAt: next as EpochMs });
				}
				if (items.length < MOVED_AT_ONCE) return zone;
			}
		};
		/** `next` or the first time after it that had no run yet: after a change of zone a time of today may come again. */
		const notRun = async (tx: Tx, automation: AutomationId, schedule: ReadSchedule, next: number | undefined) => {
			let at = next;
			while (at !== undefined && (await tx.get(runs, { automation, run: schedule.run(at) })) !== undefined)
				at = schedule.next(at);
			return (at ?? NO_TIME) as EpochMs;
		};
		/** The next time of `settings` from now: none for one that is off or no schedule. */
		const nextOf = async (tx: Tx, automation: AutomationId, settings: Settings, enabled: boolean) => {
			if (!enabled || settings.source.kind !== "schedule") return NO_TIME;
			const schedule = readSchedule(settings.source.times, await onClock(tx));
			return notRun(tx, automation, schedule, schedule.next(epochNow()));
		};

		const isPaused = async (tx: Tx) => (await tx.get(flags, { flag: PAUSED }))?.on === true;
		const pausedRow = self.query(
			flags,
			query(Flags).where((r) => eq(r.flag, PAUSED)),
			1,
		);

		const markRow = self.query(
			logTable,
			// Index `mark`.
			query(Log).orderBy((r) => r.mark, "desc"),
			1,
		);

		const clockRow = self.query(
			clock,
			query(Clock).orderBy((r) => r.clock),
			1,
		);

		/** Times worked out before (`plannedIn`): a page asks for the same days again and again. */
		const worked: LogSource["worked"] = new Map();
		/** What the log's reads need, as it is now. */
		const source = async (ctx: Ctx<PiRoamPrincipal>): Promise<LogSource> => {
			const byId = new Map<AutomationId, StoredAutomation>();
			for await (const row of automations.rows(query(Automations), ctx)) byId.set(row.automation, row);
			return {
				log: logTable,
				automations: byId,
				ran: async (automation, run, ctx) => (await runs.get({ automation, run }, ctx)) !== undefined,
				// The zone the next times were written for: a new one moves them first (`onClock`).
				here: (await clock.get({ clock: THIS }, ctx))?.timeZone ?? computerZone(),
				now: Date.now(),
				worked,
			};
		};

		return {
			timeZone: self.derive([clockRow], ([[row]]) => row?.timeZone ?? ""),
			lookAtClock: (ctx) =>
				self.tx(async (tx) => {
					await onClock(tx);
					return null;
				}, ctx),
			paused: self.derive([pausedRow], ([[row]]) => row?.on === true),
			pause: ({ paused }, ctx) =>
				self.tx((tx) => {
					tx.put(flags, { flag: PAUSED, on: paused });
					return null;
				}, ctx),
			automations: self.queries(
				automations,
				{ map: (row) => row, reads: STORED_COLUMNS },
				{
					// The key.
					one: ({ automation }: { automation: AutomationId }) =>
						query(Automations).where((r) => eq(r.automation, automation)),
					// Index `working`.
					working: ({ source }: { source: Settings["source"]["kind"] }) =>
						query(Automations)
							.where((r) => and(eq(r.source, source), eq(r.enabled, true)))
							.orderBy((r) => r.nextAt, "asc"),
					// The key's order.
					all: (_all: Record<never, never>) => query(Automations).orderBy((r) => r.automation),
				},
			),
			runs: self.queries(
				runs,
				{ map: (row) => row, reads: RUN_COLUMNS },
				{
					// Index `newest`.
					of: ({ automation }: { automation: AutomationId }) =>
						query(Runs)
							.where((r) => eq(r.automation, automation))
							.orderBy((r) => r.at, "desc"),
				},
			),
			pending: self.queries(
				runs,
				{
					map: ({ automation, making, ...row }) => ({ automation, making, row }),
					reads: ["automation", "making", ...RUN_COLUMNS],
				},
				{
					// Index `status`.
					all: (_all: Record<never, never>) =>
						query(Runs)
							.where((r) => eq(r.status, "pending"))
							.orderBy((r) => r.at, "asc"),
				},
			),
			files: self.queries(
				files,
				{ map: ({ path }) => ({ path }), reads: ["path"] },
				// The key's prefix.
				{
					of: ({ automation }: { automation: AutomationId }) =>
						query(Files)
							.where((r) => eq(r.automation, automation))
							.orderBy((r) => r.path),
				},
			),
			create: ({ automation, settings, enabled, off, actsAs }, ctx) =>
				self.tx(async (tx) => {
					tx.put(automations, {
						automation,
						settings,
						source: settings.source.kind,
						enabled,
						off,
						failures: 0,
						nextAt: await nextOf(tx, automation, settings, enabled),
						actsAs,
						secret: "",
						secretHint: "",
						session: "" as SessionId,
						sessionModel: null,
						baseline: "",
						revision: 1,
						last: null,
					});
					return null;
				}, ctx),
			change: ({ automation, settings, actsAs }, ctx) =>
				update(automation, ctx, async (row, tx) => ({
					settings,
					source: settings.source.kind,
					actsAs,
					nextAt: await nextOf(tx, automation, settings, row.enabled),
					revision: row.revision + 1,
				})),
			switchOn: ({ automation, on, off, actsAs }, ctx) =>
				update(automation, ctx, async (row, tx) => ({
					enabled: on,
					off: on ? "" : off,
					nextAt: await nextOf(tx, automation, row.settings, on),
					revision: row.revision + 1,
					// Files that landed while it was off are no news when it is switched on.
					...(on ? { failures: 0, ...(row.enabled ? {} : { baseline: "" }) } : {}),
					...(actsAs === undefined ? {} : { actsAs }),
				})),
			keepSecret: ({ automation, token, hint }, ctx) =>
				update(automation, ctx, () => ({ secret: token, secretHint: hint })),
			start: ({ automation, name, event: given, test, quiet }, ctx) =>
				self.tx(async (tx) => {
					const event = given as TriggerEvent;
					const row = await tx.get(automations, { automation });
					if (row === undefined) return null;
					const now = epochNow();
					const { source } = row.settings;
					const base: RunRow = {
						run: `run-${uuidv7()}`,
						at: now,
						source: event.source,
						status: "skipped",
						reason: "",
						summary: event.summary.slice(0, 300),
						bytes: event.bytes,
						session: "" as SessionId,
						error: "",
						test,
					};
					if (test) return pend(tx, row, name, { ...event, test: true }, { ...base, status: "pending" }, false);
					const hold = async (reason: string) =>
						quiet ? { ...base, reason } : log(tx, automation, { ...base, reason });
					const eventId = event.eventId.slice(0, 1_000);
					if ((await tx.get(seen, { automation, event: eventId })) !== undefined)
						return log(tx, automation, { ...base, reason: "duplicate" });
					if (!row.enabled) return log(tx, automation, { ...base, reason: "off" });
					if (await isPaused(tx)) return hold("paused");
					if (
						source.kind === "webhook" &&
						source.events.length > 0 &&
						!source.events.includes(event.eventType ?? "")
					) {
						await see(tx, automation, eventId, now);
						return log(tx, automation, { ...base, reason: "filtered" });
					}
					const since = (now - HOUR_MS) as EpochMs;
					const { perHour } = row.settings.limits;
					const own = await tx.page(
						runs,
						// Index `of_counted`.
						query(Runs)
							.where((r) => and(eq(r.automation, automation), eq(r.counted, true), gte(r.at, since)))
							.orderBy((r) => r.at, "desc"),
						perHour,
					);
					const all = await tx.page(
						runs,
						// Index `counted`.
						query(Runs)
							.where((r) => and(eq(r.counted, true), gte(r.at, since)))
							.orderBy((r) => r.at, "desc"),
						GLOBAL_PER_HOUR,
					);
					// The newest counted run of its own, also one before the hour (a gap may be a day).
					const last = await tx.page(
						runs,
						query(Runs)
							.where((r) => and(eq(r.automation, automation), eq(r.counted, true)))
							.orderBy((r) => r.at, "desc"),
						1,
					);
					const held = rateDecision(
						{ lastAt: last.items[0]?.at ?? 0, own: own.items.length, all: all.items.length },
						row.settings.limits,
						now,
					);
					// Not marked as seen: sent again later, it may run.
					if (held !== undefined) return hold(held);
					await see(tx, automation, eventId, now);
					return pend(tx, row, name, event, { ...base, status: "pending" }, true);
				}, ctx),
			startDue: ({ automation, name }, ctx) =>
				self.tx(async (tx) => {
					// First: a change of zone moves its next time.
					const zone = await onClock(tx);
					const row = await tx.get(automations, { automation });
					const now = epochNow();
					if (row === undefined || !row.enabled || row.settings.source.kind !== "schedule") return null;
					if (row.nextAt === NO_TIME || row.nextAt > now) return null;
					const { times } = row.settings.source;
					const schedule = readSchedule(times, zone);
					const due = schedule.due(row.nextAt, now);
					const next = await notRun(tx, automation, schedule, due.next);
					tx.update(automations, { automation }, next === NO_TIME ? FINISHED : { nextAt: next });
					// Its time names it: the same time never starts a second run, whatever stopped in between.
					const run = schedule.run(due.at);
					if ((await tx.get(runs, { automation, run })) !== undefined) return null;
					const scheduledFor = zonedText(due.at, schedule.timeZone);
					const base: RunRow = {
						run,
						at: now,
						source: "schedule",
						status: "skipped",
						reason: "",
						summary: scheduledFor,
						bytes: 0,
						session: "" as SessionId,
						error: "",
						test: false,
					};
					if (await isPaused(tx)) return log(tx, automation, { ...base, reason: "paused" });
					if (now - due.at > row.settings.limits.catchUpHours * HOUR_MS + LATE_MS)
						return log(tx, automation, { ...base, reason: "missed" });
					const event: TriggerEvent = {
						source: "schedule",
						eventId: run,
						data: {},
						summary: scheduledFor,
						bytes: 0,
						receivedAt: now,
						scheduledFor,
					};
					return pend(tx, row, name, event, { ...base, status: "pending" }, false);
				}, ctx),
			rejected: ({ automation, summary, bytes, reason }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(automations, { automation })) === undefined) return null;
					await log(tx, automation, {
						run: `run-${uuidv7()}`,
						at: epochNow(),
						source: "webhook",
						status: "rejected",
						reason,
						summary,
						bytes,
						session: "" as SessionId,
						error: "",
						test: false,
					});
					return null;
				}, ctx),
			message: ({ automation, run }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(messages, { automation, run });
					return row === undefined ? null : { text: row.text, title: row.title, note: row.note };
				}, ctx),
			making: ({ automation, run }, ctx) =>
				self.tx((tx) => {
					tx.update(runs, { automation, run }, { making: epochNow() });
					return null;
				}, ctx),
			goesTo: ({ automation, run, session, keep, model }, ctx) =>
				self.tx(async (tx) => {
					tx.update(runs, { automation, run }, { session });
					await runLog.change(tx, automation, run, { session });
					const last = (await tx.get(automations, { automation }))?.last;
					if (last?.run === run) tx.update(automations, { automation }, { last: { ...last, session } });
					if (keep) tx.update(automations, { automation }, { session, sessionModel: model });
					return null;
				}, ctx),
			knows: ({ session }, ctx) =>
				self.tx(
					async (tx) =>
						// Index `session`.
						(
							await tx.page(
								runs,
								query(Runs).where((r) => eq(r.session, session)),
								1,
							)
						).items.length > 0,
					ctx,
				),
			settle: ({ automation, run, status, reason, error }, ctx) =>
				self.tx(async (tx) => {
					const settled = await tx.get(runs, { automation, run });
					if (settled === undefined || settled.status !== "pending") return { off: false };
					tx.update(runs, { automation, run }, { status, reason, error });
					await runLog.settled(tx, automation, { ...settled, status, reason, error });
					tx.delete(messages, { automation, run });
					const row = await tx.get(automations, { automation });
					if (row === undefined) return { off: false };
					if (row.last?.run === run)
						tx.update(automations, { automation }, { last: lastOf({ ...settled, status, reason }) });
					if (status === "delivered") {
						if (row.failures > 0) tx.update(automations, { automation }, { failures: 0 });
						return { off: false };
					}
					if (status !== "failed") return { off: false };
					const failures = row.failures + 1;
					const off = failures >= MAX_FAILURES && row.enabled;
					tx.update(
						automations,
						{ automation },
						off
							? { failures, enabled: false, off: "failures", nextAt: NO_TIME, revision: row.revision + 1 }
							: { failures },
					);
					return { off };
				}, ctx),
			changed: self.derive([markRow], ([[row]]) => row?.mark ?? 0),
			mendLog: async (ctx) => {
				const since = (epochNow() - KEPT_DAYS * 24 * HOUR_MS) as EpochMs;
				for await (const { automation } of automations.rows(query(Automations), ctx))
					await self.tx(async (tx) => {
						const { items } = await tx.page(
							runs,
							// Index `newest`.
							query(Runs)
								.where((r) => and(eq(r.automation, automation), gte(r.at, since)))
								.orderBy((r) => r.at, "desc"),
							KEPT_RUNS,
						);
						// Of the calls that started nothing the log keeps the newest: the engine's older ones stay out.
						const calls = { refused: 0, ignored: 0 };
						for (const row of items) {
							const { outcome } = logRowOf(automation, row);
							if ((outcome === "refused" || outcome === "ignored") && ++calls[outcome] > KEPT_CALLS) continue;
							await runLog.mended(tx, automation, row);
						}
						return null;
					}, ctx);
				return null;
			},
			logPart: async ({ of, ...args }, ctx) => logPart(await source(ctx), of, args, ctx),
			calendar: async ({ of, ...args }, ctx) => calendarDays(await source(ctx), of, args, ctx),
			summary: async ({ of }, ctx) =>
				summaryOf(await source(ctx), of, (await flags.get({ flag: PAUSED }, ctx))?.on === true, ctx),
			logged: async ({ automation, run }, ctx) => {
				const row = await logTable.get({ automation, run }, ctx);
				return row === undefined ? null : shownRow(row);
			},
			said: ({ automation, run, session, said }, ctx) =>
				self.tx((tx) => runLog.said(tx, automation, run, session, said), ctx),
			openRuns: async ({ before, asked, failed }, ctx) => {
				const open: Static<typeof OpenRun>[] = [];
				// Index `outcome`.
				const running = query(Log).where((r) => and(inArray(r.outcome, OPEN), lt(r.at, before)));
				for await (const { automation, run, session, outcome, askedAt } of logTable.rows(running, ctx))
					if (session !== "" && (outcome === "running" || askedAt < asked))
						open.push({ automation, run, session, failed: false });
				// A session may have taken the message after its delivery gave up on it.
				const undelivered = query(Log).where((r) =>
					and(eq(r.outcome, "failed"), eq(r.endedAt, NO_TIME), gte(r.at, failed), lt(r.at, before)),
				);
				for await (const { automation, run, session, askedAt } of logTable.rows(undelivered, ctx))
					if (session !== "" && askedAt < asked) open.push({ automation, run, session, failed: true });
				return open;
			},
			tidyLog: async ({ before }, ctx) => {
				let gone = 0;
				for (;;) {
					const { items } = await logTable.page(
						// Index `time`: the oldest first.
						query(Log)
							.where((r) => lt(r.at, before))
							.orderBy((r) => r.at, "asc"),
						TIDIED_AT_ONCE,
						ctx,
					);
					// One the engine still has to send stays; it is that old only after months without its place.
					const old = items.filter((row) => row.outcome !== "starting");
					if (old.length === 0) return gone;
					await self.tx((tx) => {
						for (const { automation, run } of old) tx.delete(logTable, { automation, run });
						return null;
					}, ctx);
					gone += old.length;
				}
			},
			asked: ({ automation, run }, ctx) =>
				self.tx((tx) => {
					runLog.asked(tx, automation, run);
					return null;
				}, ctx),
			knowFiles: ({ automation, paths, baseline }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(automations, { automation })) === undefined) return null;
					const at = epochNow();
					for (const path of paths.slice(-KEPT_FILES)) tx.put(files, { automation, path, at });
					if (baseline !== undefined) tx.update(automations, { automation }, { baseline });
					return null;
				}, ctx),
			clear: ({ automation }, ctx) =>
				self.tx((tx) => {
					// Each a prefix of its table's key.
					tx.delete(automations, { automation });
					tx.deleteWhere(runs, (r) => eq(r.automation, automation));
					tx.deleteWhere(messages, (r) => eq(r.automation, automation));
					tx.deleteWhere(seen, (r) => eq(r.automation, automation));
					tx.deleteWhere(files, (r) => eq(r.automation, automation));
					tx.deleteWhere(logTable, (r) => eq(r.automation, automation));
					return null;
				}, ctx),
		};
	});
}

/** `row` as its automation's newest run. */
function lastOf({ run, at, status, reason, session }: Pick<RunRow, keyof LastRun>): LastRun {
	return { run, at, status, reason, session };
}

/** How late a timer may be before a time counts as missed, beyond the hours allowed. */
const LATE_MS = 5 * 60_000;

/** A schedule after its last time. */
const FINISHED = { nextAt: NO_TIME, enabled: false, off: "finished" } as const;
