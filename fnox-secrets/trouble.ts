// Why fnox couldn't do its work, in plain words for the person and in English for agents. fnox's own error text never
// goes further than the file that ran it.

import { PluginError } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";

const WORDS = {
	"no-fnox": ["noFnox", "the program fnox wasn't found on this machine"],
	"no-config": ["noConfig", "fnox has no global config file"],
	unreadable: ["unreadable", "fnox's config file can't be read right now"],
	locked: ["locked", "fnox can't open its key: the owner's keyring is locked"],
	slow: ["slow", "fnox didn't answer in time: the owner's keyring may be locked"],
	undecryptable: ["undecryptable", "fnox can't decrypt this secret"],
	busy: ["busy", "fnox's config kept changing; nothing was saved"],
	"not-saved": ["notSaved", "fnox didn't store the secret as expected; nothing was saved"],
	"not-encrypted": ["notEncrypted", "fnox would have stored the secret unencrypted; nothing was saved"],
	failed: ["failed", "fnox failed"],
} as const;

/** What went wrong (see `WORDS`). */
export type TroubleCode = keyof typeof WORDS;

/** The error for `code`. */
export function trouble(code: TroubleCode): PluginError {
	const [key, text] = WORDS[code];
	return new PluginError(secretsPlugin.id(code), `secrets: ${text}`, { message: messages.message(key) });
}

/** The error for a secret that isn't in the profile (any more). */
export function gone(name: string): PluginError {
	return new PluginError(secretsPlugin.id("gone"), `secrets: there is no ${name}`, {
		message: messages.message("gone", name),
	});
}
