// What the plugin declares for others: the agents' tools as a set of switches a place can turn off, and the request an
// agent raises for a secret. A request's input and answer are stored, so neither has a place for a value: the card
// saves the value first, through the owner's object (`own.ts`), and then answers with nothing.

import { bool, editor, type IdOf, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { NAME_MAX, NAME_PATTERN } from "./names.ts";
import { secretsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** The agents' tools, in the order Settings shows them. */
export const SECRETS_SWITCHES = ["list", "request"] as const;

/** The agents' tools: one switch each, seeded in Pi, switched off or on for a place. */
export const SecretsToolsKind = secretsPlugin.thing("tools", toolSwitches(SECRETS_SWITCHES, "Secrets for agents"));

/** A set of the agents' tools' id. */
export type SecretsToolsId = IdOf<typeof SecretsToolsKind>;

/** A secret's name (`names.ts`). */
export const SecretName = str({ min: 1, max: NAME_MAX, pattern: NAME_PATTERN });

/**
 * An agent asks for a secret: its name, whether a new value should replace the one there is, and where to get it. Raised
 * to the Pi's owner alone (`to`), who is the only one able to save.
 */
export const SecretRequest = secretsPlugin.request("secret", {
	version: 1,
	input: obj({ name: SecretName, replaces: bool(), url: opt(str({ max: 500 })) }),
	answer: obj({}),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: editor },
	describe: ({ name }) => `Save the secret ${name}`,
	waiting: "Waiting for the owner to save it",
});
