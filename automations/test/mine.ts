// A reader's own list for the page tests: its automations, runs and planned times are what the test sets, answered as
// the server answers them (its own grouping, `days.ts`), live.

import { allow, constant, type EpochMs, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type AutomationId,
	AutomationKind,
	type ListedAutomation,
	type LogFilter,
	type LogRow,
	MyAutomations,
	type Planned,
	type Summary,
} from "../contract.ts";
import { dateOf, dayOf } from "../days.ts";
import { daysOn, myZone } from "../words.ts";

export const PI = ids.workspace("pi");
export const NONE = 0 as EpochMs;

/** An automation in the reader's list. */
export function listed(name: string, more: Partial<ListedAutomation> = {}): ListedAutomation {
	return {
		automation: ids.thing(name.replaceAll(" ", "-"), AutomationKind) as AutomationId,
		workspace: PI as WorkspaceId,
		name,
		enabled: true,
		off: "",
		source: { kind: "schedule", times: { kind: "repeat", rule: "DTSTART:20261220T090000\nRRULE:FREQ=DAILY" } },
		nextAt: NONE,
		last: null,
		mayEdit: true,
		...more,
	};
}

let count = 0;
/** A run of automation `of`, done at `at` unless `more` says otherwise. */
export function ran(of: ListedAutomation, at: number, more: Partial<LogRow> = {}): LogRow {
	return {
		automation: of.automation,
		run: `run-${++count}`,
		at: at as EpochMs,
		dueAt: NONE,
		source: of.source.kind,
		byHand: false,
		outcome: "done",
		reason: "",
		error: "",
		summary: "",
		line: "All good",
		endedAt: (at + 120_000) as EpochMs,
		session: ids.session(`s${count}`) as SessionId,
		conversation: "1",
		entry: count,
		...more,
	};
}

const PART = 50;

/** What `MyAutomations` answers in a page test, and how a test changes it. */
export function mine(automations: readonly ListedAutomation[] = [], first: readonly LogRow[] = []) {
	const list = standInValue<ListedAutomation[]>([...automations]);
	const paused = standInValue<boolean>(false);
	const changed = standInValue<number>(1);
	let rows = first;
	let planned: readonly Planned[] = [];
	const asked: { method: string; args: unknown }[] = [];
	const answers = {
		place: { session: ids.session("s"), conversation: "1", entry: 7 } as {
			session: SessionId;
			conversation: string;
			entry: number;
		} | null,
		summary: undefined as Partial<Summary> | undefined,
	};
	const fits = (filter: LogFilter, zone: string) => (row: LogRow) =>
		(filter.automation === undefined || row.automation === filter.automation) &&
		(filter.date === undefined || dateOf(row.at, zone) === filter.date) &&
		(filter.from === undefined ||
			(filter.from === "hand" ? row.byHand : !row.byHand && row.source === filter.from)) &&
		(row.outcome !== "ignored" || filter.ignored === true);
	const failed = (row: LogRow) => row.outcome === "failed";
	const skipped = (row: LogRow) => row.outcome === "skipped" || row.outcome === "refused";
	const newest = (all: readonly LogRow[]) => [...all].sort((one, other) => other.at - one.at);
	const standIn: StandIn = {
		serve: (host) =>
			host.serve(
				MyAutomations,
				(_params, _principal, _admitted, self) => ({
					list: list.watch(self),
					paused: paused.watch(self),
					changed: changed.watch(self),
					times: async () => ({ kind: "times" as const, timeZone: "UTC", times: [] }),
					runs: async ({ filter, timeZone, after = "0" }) => {
						asked.push({ method: "runs", args: { filter, after } });
						const all = newest(rows.filter(fits(filter, timeZone)));
						const own =
							filter.outcome === undefined ? all : all.filter(filter.outcome === "failed" ? failed : skipped);
						const [from, each] = [Number(after), filter.outcome !== undefined || filter.automation !== undefined];
						const part = own.slice(from, from + PART);
						const days = [...Map.groupBy(part, (row) => dateOf(row.at, timeZone))];
						return {
							days: days.map(([date, of]) => dayOf(date, of, [], each)),
							next: from + PART < own.length ? String(from + PART) : "",
							failed: all.filter(failed).length,
							skipped: all.filter(skipped).length,
						};
					},
					days: async ({ from, count, timeZone }) => {
						asked.push({ method: "days", args: { from, count } });
						const on = (date: string) => (each: { at: number }) => dateOf(each.at, timeZone) === date;
						const dates = Array.from({ length: count }, (_, add) => daysOn(from, add));
						return {
							days: dates.map((date) =>
								dayOf(
									date,
									rows.filter((row) => row.outcome !== "ignored" && on(date)(row)),
									planned.filter(on(date)),
								),
							),
							from: (Date.now() - 90 * 86_400_000) as EpochMs,
							until: (Date.now() + 366 * 86_400_000) as EpochMs,
						};
					},
					summary: async () => ({
						failed: rows.filter((row) => failed(row) && row.at > Date.now() - 86_400_000).length,
						next: null,
						recent: list.value.map(({ automation }) => ({
							automation,
							outcomes: newest(rows.filter((row) => row.automation === automation))
								.slice(0, 12)
								.map((row) => row.outcome)
								.reverse(),
						})),
						...answers.summary,
					}),
					place: async (args) => {
						asked.push({ method: "place", args });
						return answers.place;
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	return {
		standIn,
		asked,
		answers,
		list,
		paused,
		zone: myZone,
		/** The runs from now on. */
		runs: (next: readonly LogRow[]) => {
			rows = next;
			changed.set(changed.value + 1);
		},
		planned: (next: readonly Planned[]) => {
			planned = next;
			changed.set(changed.value + 1);
		},
	};
}
