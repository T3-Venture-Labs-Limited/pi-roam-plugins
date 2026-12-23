// The computer's time zone on the page: the one of the machine Pi runs on, live. The reader's own (`myZone`) may be
// another: a phone at home while the laptop travels.

import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { ComputerClock } from "./contract.ts";

const ZONE = ["timeZone"] as const;

/** The zone schedules follow, `undefined` until it is known. */
export function useComputerZone(): string | undefined {
	const clock = useHeld(ComputerClock, {}, ZONE);
	return clock.kind === "ready" ? clock.held.data.timeZone || undefined : undefined;
}
