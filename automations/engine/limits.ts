// The limits of event-driven runs, ohmydsh's packages/triggers `rateDecision` and `RejectLimiter` (MIT, Superdao): per
// automation at least `gapSeconds` between two runs and at most `perHour` an hour, and a cap an hour over all of them.

/** The most event-driven runs an hour over every automation of a Pi. */
export const GLOBAL_PER_HOUR = 60;

/** How many failed deliveries in a row turn an automation off. */
export const MAX_FAILURES = 3;

/** An hour, in milliseconds. */
export const HOUR_MS = 3_600_000;

/** What the limits read: the newest counted run's time (0: none), and the counted runs of the last hour. */
export type Counted = { readonly lastAt: number; readonly own: number; readonly all: number };

/** Why a run is held back now (`undefined`: it may go). */
export function rateDecision(
	{ lastAt, own, all }: Counted,
	limits: { readonly perHour: number; readonly gapSeconds: number },
	now: number,
	globalPerHour = GLOBAL_PER_HOUR,
): "min-interval" | "rate-limited" | "global-rate-limited" | undefined {
	if (now - lastAt < limits.gapSeconds * 1000) return "min-interval";
	if (own >= limits.perHour) return "rate-limited";
	if (all >= globalPerHour) return "global-rate-limited";
	return undefined;
}

/** At most `perMinute` log rows of refused webhook calls in a rolling minute, so a scanner can't flood the log. */
export class RejectLimiter {
	private stamps: number[] = [];
	private readonly perMinute: number;
	constructor(perMinute = 10) {
		this.perMinute = perMinute;
	}
	allow(now: number): boolean {
		this.stamps = this.stamps.filter((at) => now - at < 60_000);
		if (this.stamps.length >= this.perMinute) return false;
		this.stamps.push(now);
		return true;
	}
}
