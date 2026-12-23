// Automations on the server: the two kinds, their store, what starts runs (the timer, the watchers, the webhook route)
// and what delivers them, and each person's list.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveAutomation } from "./automation.ts";
import { serveHooks } from "./hook-route.ts";
import { serveClock, serveMine } from "./mine.ts";
import { servePlaces } from "./places.ts";
import { serveResults } from "./results.ts";
import { serveRunner } from "./runner.ts";
import { serveStore } from "./store.ts";
import { serveSwitches } from "./switches.ts";
import { serveWatchers } from "./watch.ts";

export default defineFacet((host) => {
	serveStore(host);
	servePlaces(host);
	serveAutomation(host);
	serveSwitches(host);
	serveMine(host);
	serveClock(host);
	serveRunner(host);
	serveResults(host);
	serveWatchers(host);
	serveHooks(host);
});
