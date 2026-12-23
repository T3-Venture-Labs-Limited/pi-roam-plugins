// The time zone of this computer, now: the one its clock shows. Read from the system at each use, since a running
// program keeps the zone it started with, also after the computer's was changed (a laptop that travels).

import { readlinkSync } from "node:fs";

/** The variables naming a fake, for tests and throwaway Pis: nobody changes a machine's real zone to try this. */
export const FAKES = {
	/** The link that names the zone, in place of `/etc/localtime`. */
	localtime: "AUTOMATIONS_LOCALTIME",
	/** How often the clock and its zone are looked at, in ms, in place of a minute. */
	look: "AUTOMATIONS_LOOK_MS",
} as const;

/** The longest anything waits before it looks at the clock and its zone again. */
export const lookMs = (): number => Number(process.env[FAKES.look] || 60_000);

/**
 * The zone this computer's clock is set to now. `known`: the one it had when last read, for the moment in which the
 * system's link is being replaced.
 */
export function computerZone(known?: string): string {
	try {
		// `/usr/share/zoneinfo/Europe/Paris`, on macOS `/var/db/timezone/zoneinfo/Europe/Paris`.
		const named = readlinkSync(process.env[FAKES.localtime] || "/etc/localtime").split("/zoneinfo/")[1];
		const zone = named === undefined ? undefined : ownName(named);
		if (zone !== undefined) return zone;
	} catch (error) {
		if ((error as { code?: string }).code === "ENOENT" && known !== undefined) return known;
	}
	// A system that keeps its zone another way: what this program was started with.
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The name `Intl` has for zone `name`, `undefined` for one it doesn't know. */
function ownName(name: string): string | undefined {
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
	} catch {
		return undefined;
	}
}
