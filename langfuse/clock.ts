// The laptop's time zone now, from the system's own setting: a running program keeps the zone it started with, also after
// he travelled. From `needs-you/env.ts`.

import { readlinkSync } from "node:fs";

export function timeZone(): string {
	try {
		const zone = readlinkSync("/etc/localtime").split("/zoneinfo/")[1];
		if (zone !== undefined && Intl.supportedValuesOf("timeZone").includes(zone)) return zone;
	} catch {
		// No link there: what this program knows.
	}
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
