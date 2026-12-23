// What other plugins' server code may use of the secrets: which names there are, one value by its name, and that something
// changed. Only code on this Pi's server reaches it (a local object: no page, no session's worker, no agent), and it changes
// nothing: adding and replacing stay the owner's, through the form `contract.web.ts` offers. Whoever reads a value uses it
// at once and keeps it nowhere: not in state, a table, a log or an error.

import { arr, int, method, obj, str } from "@earendil-works/pi-roam/v1";
import { NAME_MAX, NAME_PATTERN } from "./names.ts";
import { secretsPlugin } from "./plugin.ts";

/** The secrets, for other plugins on the server (see the file's head). */
export const PluginSecrets = secretsPlugin.local("for-plugins", {
	version: 1,
	params: {},
	members: {
		/** Every secret's name. */
		names: method(obj({}), arr(str())),
		/** One value, decrypted now; refused with fnox's trouble in plain words. */
		read: method(obj({ name: str({ min: 1, max: NAME_MAX, pattern: NAME_PATTERN }) }), obj({ value: str() })),
		/** Grows with each save or delete through Pi; a terminal's change isn't told. */
		revision: int(),
	},
});
