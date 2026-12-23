// The memory on the server: the notes and documents for chats' agents, the switches a place sets over them, and the page.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveVault } from "./agent-server.ts";
import { VAULT_SWITCHES, VaultToolsKind } from "./contract.ts";
import { serveDesk } from "./desk-server.ts";
import { serveMemoryPage } from "./page-server.ts";
import { vaultPlugin } from "./plugin.ts";

/** The switches, a value per thing. */
const Switches = vaultPlugin.thingValue(VaultToolsKind, "switches", switchesValue(VAULT_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, VaultToolsKind, VAULT_SWITCHES, Switches);
	serveDesk(host);
	serveVault(host);
	serveMemoryPage(host);
});
