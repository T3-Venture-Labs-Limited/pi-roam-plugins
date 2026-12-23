// The agents' tools: which secrets there are and how to use one, and asking the owner for one. Neither ever answers a
// value. A command gets its secrets from fnox itself, in the agents' ordinary shell.

import {
	agentTool,
	arr,
	bool,
	type Context,
	described,
	invalid,
	obj,
	oneOf,
	opt,
	SessionRequestReceipt,
	str,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { SecretName, SecretRequest, SecretsToolsKind } from "./contract.ts";
import { PROFILE } from "./names.ts";
import { AgentSecrets, SecretInfo } from "./own.ts";

const LIST = agentTool(SecretsToolsKind.name, "list");
const REQUEST = agentTool(SecretsToolsKind.name, "request");

/** The namespace's line in every request: what makes an agent look here instead of asking for a key in the chat. */
export const DESCRIPTION =
	"The owner's API keys and other secrets: use one in a command, request_secret for a missing one.";

export const INSTRUCTIONS =
	"Never ask for a secret in the conversation and never print, read out or write down a value. " +
	`${LIST} says which there are and how a command gets one; ${REQUEST} asks the owner for a missing one.`;

/** Where a conversation works now; none when it works nowhere. */
export type LocationOf = (conversation: ConversationKey, context: Context) => Promise<Location | undefined>;

type Api = { readonly conversationId: Parameters<typeof conversationKey>[0] };

/** How a command gets a secret, with the config's path in it so that a project's `fnox.toml` never answers instead. */
export function howTo(config: string): string {
	const path = `'${config.replaceAll("'", `'\\''`)}'`;
	return (
		"Run the command that needs a secret NAME with your ordinary shell tool, like this example:\n" +
		`fnox -c ${path} -P ${PROFILE} --no-defaults --if-missing error exec --redact --only NAME -- ` +
		`sh -c 'curl -sS -H "Authorization: Bearer $NAME" https://api.example.com/me'\n` +
		"Keep the single quotes: outside them your own shell would put an empty text for $NAME. Several secrets: --only A,B. " +
		"Its output shows [REDACTED] for a value. Never do this in a terminal window: values aren't hidden there. Never " +
		"print, encode or save a value, and never run fnox get, export or env."
	);
}

/** Refuses a conversation that works on another machine than `machine`, or on none: fnox and its key are only there. */
export function checkMachine(at: Pick<Location, "machine"> | undefined, machine: MachineId): void {
	if (at?.machine !== machine)
		throw invalid("args", "secrets: these secrets can only be used on this Pi's own machine, and you work elsewhere");
}

/** The tools; `locationOf` says where the calling conversation works. */
export function secretsTools(locationOf: LocationOf) {
	/** What the agents may know, for a conversation working on the machine fnox is on; refused elsewhere. */
	const look = async (api: Api, context: Context) => {
		const known = await chord(async (ctx) => (await ctx.get(AgentSecrets, {})).look({}, ctx), context);
		const at = await locationOf(conversationKey(api.conversationId), context);
		if (at?.machine !== known.machine)
			throw invalid(
				"args",
				"secrets: these secrets can only be used on this Pi's own machine, and you work elsewhere",
			);
		return known;
	};
	return [
		defineTool({
			name: LIST,
			description:
				"Lists the owner's secrets (API keys, tokens, passwords) you may use: names and what each is for, never a " +
				"value. `use` says how a command gets one.",
			parameters: obj({}),
			structuredOutputSchema: obj({ secrets: arr(SecretInfo), use: str() }),
			replay: "safe",
			execute: async (_args, api, context) => {
				const { secrets, config } = await look(api, context);
				return answered({ secrets, use: howTo(config) });
			},
		}),
		defineTool({
			name: REQUEST,
			description:
				"Asks the owner for one secret (request_secret): a card in this conversation and their Inbox, where they save " +
				"it without you seeing it. Returns at once; end your turn if you can't go on without it, their answer comes " +
				`to this conversation. When it says resolved, check with ${LIST} that the secret is there. A secret there is ` +
				"already isn't asked for again: status `exists`; if its value stopped working, ask with `replace: true`.",
			parameters: obj({
				name: described(
					SecretName,
					"Its name as an environment variable, by the service's own convention, such as REPLICATE_API_TOKEN.",
				),
				why: described(
					str({ min: 1, max: 500 }),
					"What you need it for, in a short plain sentence for the owner. It becomes the secret's description.",
				),
				url: opt(described(str({ max: 500 }), "The https address of the page where the owner gets it.")),
				replace: opt(
					described(bool(), "Ask for a new value for a secret there is, because the old one stopped working."),
				),
			}),
			structuredOutputSchema: obj({
				status: oneOf("asked", "exists"),
				request: opt(SessionRequestReceipt),
				use: opt(str()),
			}),
			execute: async ({ name, why, url, replace = false }, api, context) => {
				const { secrets, config, owner } = await look(api, context);
				const exists = secrets.some((secret) => secret.name === name);
				if (exists && !replace) return answered({ status: "exists" as const, use: howTo(config) });
				const input = { name, replaces: exists, ...(url === undefined ? {} : { url }) };
				const request = await raiseAsAgents(SecretRequest, { input, why, to: [owner] }, context);
				return answered({ status: "asked" as const, request });
			},
		}),
	];
}
