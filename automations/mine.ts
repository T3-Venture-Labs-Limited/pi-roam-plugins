// `MyAutomations` on the server: every automation a person may read, wherever it lives, live, for the Automations app.
// The things layer lists things a place at a time; this reads the person's own answers (`Gives`) at each place an
// automation lives in and shows those that give them Read, so it follows a role changed, a move and an archive.

import {
	allow,
	type CallerKey,
	type Ctx,
	callerKeyOf,
	constant,
	deny,
	type EpochMs,
	type FacetHost,
	type PiRoamPrincipal,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, Gives, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { computerZone } from "./clock.ts";
import {
	type AutomationId,
	ComputerClock,
	type Day,
	KEPT_DAYS,
	type ListedAutomation,
	type LogRow,
	MyAutomations,
} from "./contract.ts";
import { nextTimes, readSchedule, ScheduleError } from "./engine/schedule.ts";
import { followed } from "./followed.ts";
import { checkZone, plannedUntil } from "./log-read.ts";
import { AutomationPlaces, type Placed } from "./places.ts";
import { placeOf } from "./results.ts";
import { AutomationsStore } from "./store.ts";

/** What one place gives a person: their ticks on each thing there. */
type Given = { [thing: string]: { ticks: string[] } };

/** Serves `MyAutomations` on `host`. */
export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		MyAutomations,
		(_params, principal, _admitted, self) => {
			const store = self.get(AutomationsStore, {});
			const places = self.get(AutomationPlaces, {});
			const runtime = self.registry(ServerRuntime);
			const rows = self.liveQuery(store.automations.all, {}, { first: 5_000 });
			const caller = callerKeyOf(callerOfPrincipal(principal));
			/** What each place gives this person, by place, live: the places change as automations come, go and move. */
			const given = self.follow(
				followed<{ [place: string]: Given }>(
					() => runtime.value.host,
					"a person's automations",
					(root, tell) => followGiven(root, places.list, caller, tell),
				),
			);
			const list = self.derive([places.list, rows, given], ([placed, { rows }, byPlace]) => {
				const stored = new Map(rows.map((row) => [row.automation, row]));
				return placed.flatMap(({ automation, name, workspace }): ListedAutomation[] => {
					const row = stored.get(automation);
					const ticks = byPlace[workspace]?.[automation]?.ticks;
					if (row === undefined || ticks?.includes("read") !== true) return [];
					const { enabled, off, nextAt, last } = row;
					const { source } = row.settings;
					const mayEdit = ticks.includes("edit");
					return [{ automation, workspace, name, enabled, off, source, nextAt, last, mayEdit }];
				});
			});
			/** The automations whose runs this person may see, once their rights are known. */
			const mine = async (ctx: Ctx<PiRoamPrincipal>) => {
				const now = (await until(list, () => true, ctx)) ?? [];
				return {
					of: now.map((row) => row.automation),
					edits: new Set(now.flatMap((row) => (row.mayEdit ? [row.automation] : []))),
				};
			};
			return {
				changed: store.changed,
				runs: async ({ filter, timeZone, after }, ctx) => {
					checkZone(timeZone);
					const { of, edits } = await mine(ctx);
					const part = await store.logPart(
						{ of, filter, timeZone, ...(after === undefined ? {} : { after }) },
						ctx,
					);
					return { ...part, days: part.days.map((day) => readable(day, edits)) };
				},
				days: async ({ from, count, timeZone }, ctx) => {
					checkZone(timeZone);
					const { of, edits } = await mine(ctx);
					const days = await store.calendar({ of, from, count, timeZone }, ctx);
					const now = Date.now();
					return {
						days: days.map((day) => readable(day, edits)),
						from: (now - KEPT_DAYS * DAY_MS) as EpochMs,
						until: plannedUntil(now),
					};
				},
				summary: async (_args, ctx) => store.summary({ of: (await mine(ctx)).of }, ctx),
				place: async ({ automation, run }, ctx) => {
					if (!(await mine(ctx)).of.includes(automation)) return null;
					return placeOf({ store, automation, run, server: runtime.value.host }, ctx);
				},
				times: async ({ times, count }) => timesOf(times, count),
				paused: store.paused,
				list,
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("automations: a person's own list")),
		},
	);
}

const DAY_MS = 86_400_000;

/** `day` without what sessions said of runs whose automation the reader may not edit: they are sessions of others. */
function readable(day: Day, edits: ReadonlySet<AutomationId>): Day {
	const shown = (row: LogRow) => {
		if (edits.has(row.automation)) return row;
		return { ...row, line: "", error: row.conversation === "" ? row.error : "" };
	};
	return { ...day, runs: day.runs.map(shown) };
}

/** Serves `ComputerClock` on `host`: to a person, and to a session's agents, who say times to people. */
export function serveClock(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ComputerClock,
		(_params, _principal, _admitted, self) => ({ timeZone: self.get(AutomationsStore, {}).timeZone }),
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" || principal.kind === "worker"
						? allow({})
						: deny("automations: people and their agents read the clock"),
				),
		},
	);
}

/** Follows what `caller` gets at each place of `places`, handing over all of it at each change; answers its end. */
async function followGiven(
	root: Ctx<PiRoamPrincipal>,
	places: Watchable<Placed[]>,
	caller: CallerKey,
	tell: (value: { [place: string]: Given }) => void,
): Promise<() => Promise<void>> {
	const held = new Map<WorkspaceId, { given: Given; stop(): Promise<void> }>();
	const publish = () => tell(Object.fromEntries([...held].map(([place, { given }]) => [place, given])));
	const sync = async () => {
		const wanted = new Set(places.value.map((place) => place.workspace));
		for (const [place, each] of held) {
			if (wanted.has(place)) continue;
			held.delete(place);
			await each.stop();
		}
		for (const place of wanted) {
			if (held.has(place)) continue;
			const gives = await root.get(Gives, { workspace: place, callerKey: caller });
			const answers = await gives.answers.watch(root);
			const each = {
				given: givenOf(answers.value),
				stop: async () => {
					await answers.stop();
					gives.release();
				},
			};
			held.set(place, each);
			answers.start(async (call) => {
				each.given = call.kind === "value" ? givenOf(call.value) : {};
				if (held.get(place) === each) publish();
			});
		}
		publish();
	};
	const watch = await places.watch(root);
	watch.start(sync);
	await sync();
	return async () => {
		await watch.stop();
		for (const each of held.values()) await each.stop();
	};
}

/** Only the ticks of `answers`: a rename or a move elsewhere in the place is no change of them. */
function givenOf(answers: Readonly<Record<string, { readonly ticks: readonly string[] }>>): Given {
	return Object.fromEntries(Object.entries(answers).map(([thing, { ticks }]) => [thing, { ticks: [...ticks] }]));
}

/** The next `count` times of `times`, or why it can't be read. */
function timesOf(times: Parameters<typeof nextTimes>[0], count: number) {
	const here = computerZone();
	try {
		return {
			kind: "times" as const,
			timeZone: readSchedule(times, here).timeZone,
			times: nextTimes(times, Date.now(), count, here) as EpochMs[],
		};
	} catch (error) {
		if (!(error instanceof ScheduleError)) throw error;
		return { kind: "unreadable" as const, why: error.message };
	}
}
