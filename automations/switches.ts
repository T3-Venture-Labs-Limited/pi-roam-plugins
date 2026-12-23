// The Pi's one switches thing on the server: pausing every automation, and the import of ohmydsh's.

import { type FacetHost, forbidden, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SwitchesKind } from "./contract.ts";
import { importOhmydsh } from "./import.ts";
import { AutomationsStore } from "./store.ts";

/** Serves the switches kind on `host`. */
export function serveSwitches(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, SwitchesKind, {
		accepts: { 1: { methods: { importOhmydsh: { args: (args) => args } } } },
		implement: ({ caller, self }) => {
			const store = self.get(AutomationsStore, {});
			const runtime = self.registry(ServerRuntime);
			return {
				paused: () => store.paused,
				pauseAll: (args, ctx) => store.pause(args, ctx),
				importOhmydsh: ({ workspace, follow = false }, ctx) => {
					if (caller.kind !== "person") throw forbidden("automations: a person imports");
					const { home, host: server } = runtime.value;
					return server.root(
						(root) => importOhmydsh({ workspace, person: caller.person, home, follow }, root),
						ctx,
					);
				},
			};
		},
	});
}
