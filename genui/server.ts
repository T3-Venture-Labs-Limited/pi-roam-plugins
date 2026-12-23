// The plugin on the server: its tools kind, whose switches are the harness's. Everything else is the page's and the
// agents': the plugin keeps no data and answers no route.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { GENUI_SWITCHES, GenuiToolsKind } from "./contract.ts";
import { genuiPlugin } from "./plugin.ts";

/** The tools' switches, a value per thing. */
const Switches = genuiPlugin.thingValue(GenuiToolsKind, "switches", switchesValue(GENUI_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, GenuiToolsKind, GENUI_SWITCHES, Switches);
});
