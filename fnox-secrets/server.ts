// The secrets on the server: the store over fnox with the facet's life, the owner's object, the agents' one, the one for
// other plugins' server code, and the switches of the agents' tools.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	type PiRoamPrincipal,
	PluginError,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, OneThing, People, ServerRuntime, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { PluginSecrets } from "./contract.server.ts";
import { SECRETS_SWITCHES, SecretRequest, SecretsToolsKind } from "./contract.ts";
import { FnoxStore } from "./fnox-store.ts";
import { AgentSecrets, OwnSecrets } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";

/** The tools' switches, a value per thing. */
const SecretsSwitches = secretsPlugin.thingValue(SecretsToolsKind, "switches", switchesValue(SECRETS_SWITCHES));

export default defineFacet((host, self) => {
	/** The store while the facet runs: one, so its changes are one queue. */
	let current: FnoxStore | undefined;
	const store = (): FnoxStore => {
		if (current === undefined) throw new PluginError(secretsPlugin.id("starting"), "secrets: not started yet");
		return current;
	};
	/** The store once it runs: another plugin starting beside this one waits for it. */
	let started = Promise.withResolvers<FnoxStore>();
	/** The saves and deletes so far, and each live object that shows their count to other plugins. */
	let revision = 0;
	const hearers = new Set<(revision: number) => void>();
	const told = () => {
		revision++;
		for (const hear of hearers) hear(revision);
	};
	serveToolSwitches(host, SecretsToolsKind, SECRETS_SWITCHES, SecretsSwitches);
	serveRequestTypes(self, [SecretRequest]);
	contribute(host, secretsPlugin.id("store"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.open(
			async () => {
				const folder = join(runtime.value.dataDir, "plugin-data", secretsPlugin.name);
				// Copies a killed server left: ciphertext, and of no more use.
				await rm(folder, { recursive: true, force: true });
				current = new FnoxStore({ folder });
				started.resolve(current);
				return current;
			},
			async (ending) => {
				current = undefined;
				started = Promise.withResolvers();
				await ending.settled();
			},
		);
	});
	host.serve(
		OwnSecrets,
		() => ({
			list: () => store().list(),
			read: async ({ name }, ctx) => ({ value: await store().read(name, ctx.abortSignal) }),
			// A change under way is finished, also when the page that asked goes: half a change is none.
			save: async (args) => {
				const saved = await store().save(args);
				if (saved === "saved") told();
				return saved;
			},
			describe: async ({ name, description }) => {
				await store().describe(name, description);
				return null;
			},
			remove: async ({ name }) => {
				await store().remove(name);
				told();
				return null;
			},
		}),
		{ admit: admitOwner },
	);
	host.serve(PluginSecrets, (_params, self) => {
		const count = self.writable(revision);
		self.open(
			async () => {
				count.set(revision);
				const hear = (now: number) => count.set(now);
				hearers.add(hear);
				return hear;
			},
			(hear) => void hearers.delete(hear),
		);
		return {
			names: async () => (await (await started.promise).list()).map(({ name }) => name),
			read: async ({ name }, ctx) => ({ value: await (await started.promise).read(name, ctx.abortSignal) }),
			revision: self.derive([count], ([now]) => now),
		};
	});
	host.serve(
		AgentSecrets,
		(_params, _principal, _admitted, own) => {
			const device = own.get(OneThing, { kind: ThisDevice.name });
			const people = own.get(People, {});
			return {
				look: async (_args, ctx) => ({
					secrets: await store().list(),
					config: store().config,
					machine: device.thing.value as MachineId,
					owner: (await people.owner({}, ctx)).person,
				}),
			};
		},
		{ admit: agentsOnly },
	);
});

/** Admits a session's worker, for its agents; nobody else. */
function agentsOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("secrets: a session's agents only"),
	);
}
