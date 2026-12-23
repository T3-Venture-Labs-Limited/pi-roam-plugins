// What the plugin's own facets share: the owner's object, the only way to a value or a change, and the agents' one,
// which has names and descriptions. A value is a method's argument or answer and never state: state is kept and copied.

import {
	arr,
	bool,
	method,
	obj,
	oneOf,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SecretName } from "./contract.ts";
import { DESCRIPTION_MAX, VALUE_MAX } from "./names.ts";
import { secretsPlugin } from "./plugin.ts";

/** A secret as the lists show it. */
export const SecretInfo = obj({ name: str(), description: str() });

/** A secret as the lists show it (see `SecretInfo`). */
export type SecretInfo = Static<typeof SecretInfo>;

const Description = str({ max: DESCRIPTION_MAX });

/** The secrets, for the owner alone. */
export const OwnSecrets = secretsPlugin.remote("own", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), arr(SecretInfo)),
		/** One value, decrypted now. */
		read: method(obj({ name: SecretName }), obj({ value: str() })),
		/** Saves a value; `exists`: nothing was done, the name has one and `replace` wasn't asked for. */
		save: method(
			obj({
				name: SecretName,
				value: str({ min: 1, max: VALUE_MAX, pattern: "\\S" }),
				description: Description,
				replace: bool(),
			}),
			oneOf("saved", "exists"),
		),
		describe: method(obj({ name: SecretName, description: Description })),
		remove: method(obj({ name: SecretName })),
	},
});

/** What an agent may know, for any session's agents: no value, nothing to change. */
export const AgentSecrets = secretsPlugin.remote("agents", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		look: method(
			obj({}),
			obj({
				secrets: arr(SecretInfo),
				/** fnox's global config, a full path on `machine`. */
				config: str(),
				/** The machine fnox is on: This device. */
				machine: MachineId,
				/** Who can save a secret. */
				owner: PersonId,
			}),
		),
	},
});
