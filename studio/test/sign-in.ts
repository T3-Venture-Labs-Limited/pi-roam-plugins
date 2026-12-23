// Signs the owner in to a subscription as a person does, over Pi's own sign-in forms' objects, with the company's sign-in
// service played by this process: the real flow, the real stored credential, a made-up token.
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { SignInService } from "../contract.ts";
import { signInKind } from "../sign-in-kinds.ts";

/** A token as each company writes one: ChatGPT's says the account and its plan. */
export function madeUpToken(plan = "plus", mark = "live"): string {
	const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
	const claims = { "https://api.openai.com/auth": { chatgpt_plan_type: plan, chatgpt_account_id: "acc-made-up" } };
	return `${part({ alg: "none" })}.${part(claims)}.signature-${mark}`;
}

/** Plays both sign-in services in this process's `fetch`; `tokens` is what they hand out next. */
export function signInServices(): {
	tokens: { grok: string; chatgpt: string; expiresIn: number; refuse: boolean };
	refreshed: () => number;
	end: () => void;
} {
	const real = globalThis.fetch;
	const tokens = { grok: "grok-token-live", chatgpt: madeUpToken(), expiresIn: 21_600, refuse: false };
	let refreshes = 0;
	globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		const answer = (value: object, status = 200) => Response.json(value, { status });
		const refreshing = String(init?.body ?? "").includes("grant_type=refresh_token");
		if (/oauth2?\/token$/.test(url) && refreshing) {
			refreshes++;
			if (tokens.refuse) return answer({ error: "invalid_grant" }, 400);
		}
		if (url === "https://auth.x.ai/oauth2/device/code")
			return answer({
				device_code: "device",
				user_code: "ABCD-EFGH",
				verification_uri: "https://accounts.x.ai/device",
				interval: 1,
				expires_in: 600,
			});
		if (url === "https://auth.x.ai/oauth2/token")
			return answer({ access_token: tokens.grok, refresh_token: "grok-refresh", expires_in: tokens.expiresIn });
		if (url === "https://auth.openai.com/api/accounts/deviceauth/usercode")
			return answer({ device_auth_id: "device", user_code: "ABCD-EFGH", interval: 1 });
		if (url === "https://auth.openai.com/api/accounts/deviceauth/token")
			return answer({ authorization_code: "code", code_verifier: "verifier" });
		if (url === "https://auth.openai.com/oauth/token")
			return answer({
				access_token: tokens.chatgpt,
				refresh_token: "chatgpt-refresh",
				expires_in: tokens.expiresIn,
			});
		if (/^https:\/\/[^/]*(x\.ai|openai\.com|chatgpt\.com|pi\.dev)\//.test(url)) return answer({ data: [] }, 404);
		return real(input, init);
	}) as typeof fetch;
	return {
		tokens,
		refreshed: () => refreshes,
		end: () => {
			globalThis.fetch = real;
		},
	};
}

/** Signs `owner` in and makes the model provider at Pi; answers its thing. */
export async function signIn(t: TestServer, owner: PagePerson, service: SignInService): Promise<ThingId> {
	const kind = signInKind(service);
	const client = await t.client(owner, context);
	try {
		return await client.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIn, {});
			const attempt = await signIns.start(
				{ flow: flowOf(kind), method: "oauth", way: { kind: "option", option: "device_code" } },
				ctx,
			);
			await until(signIns.attempt, (now) => now?.status !== "working", within("the sign-in", ctx));
			const now = signIns.attempt.value;
			if (now?.status !== "done") throw new Error(`the sign-in ended: ${JSON.stringify(now)}`);
			return await t.host.root(async (own) => made(kind.name, attempt, owner, own), context);
		}, context);
	} finally {
		await client.close(context);
	}
}

async function made(kind: string, attempt: string, owner: PagePerson, ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const things = await ctx.get(Things, {});
	const workspace = await things.pi({}, ctx);
	const by = { kind: "person", person: owner.person } as const;
	return (await things.make({ kind, name: kind, workspace, input: { attempt }, by } as never, ctx)).thing;
}
