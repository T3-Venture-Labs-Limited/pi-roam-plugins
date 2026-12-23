/// <reference lib="esnext.temporal" />
// The clock's rules: which day it is for a journal, which check-in is at hand, and when a reminder is due, all by this
// computer's present time zone. A day lasts until 04:00: who writes at half past midnight writes about the day before.

import type { Slot } from "./note.ts";

const HOUR = 60 * 60 * 1_000;
/** When a new day begins. */
const DAY_STARTS = 4;
/** From when on the evening is offered. */
const EVENING_STARTS = 17;
/** How late a reminder still comes. */
const LATE_MS = 3 * HOUR;

/** The two times of day of the reminders, `11:00`. */
export type Times = { readonly morning: string; readonly evening: string };

const shifted = (now: number, zone: string) =>
	Temporal.Instant.fromEpochMilliseconds(now)
		.toZonedDateTimeISO(zone)
		.toPlainDateTime()
		.subtract({ hours: DAY_STARTS });

/** The journal's day at `now`, `2026-12-22`. */
export const dayOf = (now: number, zone: string): string => shifted(now, zone).toPlainDate().toString();

/** The check-in at hand at `now`. */
export const slotOf = (now: number, zone: string): Slot =>
	shifted(now, zone).hour < EVENING_STARTS - DAY_STARTS ? "morning" : "evening";

/** `day` moved by `days`. */
export const dayAfter = (day: string, days: number): string => Temporal.PlainDate.from(day).add({ days }).toString();

/** Whether `day` is a Saturday or Sunday. */
export const isWeekend = (day: string): boolean => Temporal.PlainDate.from(day).dayOfWeek > 5;
export const isSunday = (day: string): boolean => Temporal.PlainDate.from(day).dayOfWeek === 7;

/** The moment of `time` on the journal's day `day`: a time after midnight is still that day's. */
export function momentOf(day: string, time: string, zone: string): number {
	const at = Temporal.PlainTime.from(time);
	const date = Temporal.PlainDate.from(day).add({ days: at.hour < DAY_STARTS ? 1 : 0 });
	return date.toZonedDateTime({ timeZone: zone, plainTime: at }).epochMilliseconds;
}

/**
 * The check-in whose time has come at `now` and that isn't done (`""`: none), and whether it is still soon enough to
 * say so: after three hours the mark in the sidebar is all.
 */
export function dueAt(
	{
		day,
		times,
		done,
	}: { readonly day: string; readonly times: Times; readonly done: Readonly<Record<Slot, boolean>> },
	now: number,
	zone: string,
): { readonly slot: Slot | ""; readonly soon: boolean } {
	const evening = momentOf(day, times.evening, zone);
	const morning = momentOf(day, times.morning, zone);
	const [slot, at] = now >= evening ? (["evening", evening] as const) : (["morning", morning] as const);
	if (now < at || done[slot]) return { slot: "", soon: false };
	return { slot, soon: now - at < LATE_MS };
}
