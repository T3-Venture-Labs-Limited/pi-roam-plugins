/// <reference lib="esnext.temporal" />
// The clock's rules: until when something is snoozed, and which check of the day is due, both by the laptop's present
// time zone.

import type { EpochMs } from "@earendil-works/pi-roam/v1";

/** How long an item can be snoozed. */
export type SnoozeFor = "3-hours" | "tomorrow" | "monday";

const HOUR = 60 * 60 * 1_000;
/** When snoozed things are back: he works from the early afternoon. */
const BACK_AT = { hour: 12 } as const;

const local = (now: number, zone: string) => Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone);

/** When something snoozed at `now` is back. */
export function snoozeEnd(until: SnoozeFor, now: number, zone: string): EpochMs {
	if (until === "3-hours") return (now + 3 * HOUR) as EpochMs;
	const today = local(now, zone);
	// Monday is day 1: from a Monday the next one, never today.
	const days = until === "tomorrow" ? 1 : 8 - today.dayOfWeek;
	return today.toPlainDate().add({ days }).toZonedDateTime({ timeZone: zone, plainTime: BACK_AT })
		.epochMilliseconds as EpochMs;
}

/**
 * Whether a check is due: the newest of today's `times` (`"11:00"`) that has passed is later than the last check. So
 * times missed are made up once, the same day, and a new day waits for its first time.
 */
export function checkDue(times: readonly string[], last: number, now: number, zone: string): boolean {
	const today = local(now, zone).toPlainDate();
	const passed = times
		.map((time) => today.toZonedDateTime({ timeZone: zone, plainTime: time }).epochMilliseconds)
		.filter((at) => at <= now);
	return passed.length > 0 && Math.max(...passed) > last;
}

/** The next time of `times` after `now`; `undefined`: there are none. */
export function nextCheck(times: readonly string[], now: number, zone: string): number | undefined {
	const today = local(now, zone).toPlainDate();
	const next = [0, 1]
		.flatMap((days) =>
			times.map(
				(time) => today.add({ days }).toZonedDateTime({ timeZone: zone, plainTime: time }).epochMilliseconds,
			),
		)
		.filter((at) => at > now);
	return next.length === 0 ? undefined : Math.min(...next);
}
