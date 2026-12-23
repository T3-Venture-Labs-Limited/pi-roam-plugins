// Which of Pi's model provider kinds stands behind each subscription, for the server and the page.
import { type BuiltInModelProvider, builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import type { SignInService } from "./contract.ts";

export const SERVICES = ["grok", "chatgpt"] as const satisfies readonly SignInService[];

/** pi-ai's provider behind each: "Sign in with SuperGrok or X Premium", and "OpenAI (ChatGPT Plus/Pro)". */
const PROVIDERS = { grok: "xai", chatgpt: "openai-codex" } as const satisfies Record<SignInService, string>;

/** The kind of `service`'s sign-ins. */
export function signInKind(service: SignInService): BuiltInModelProvider {
	return builtInKindOf(PROVIDERS[service])!;
}
