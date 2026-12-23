// The subscriptions Studio may use: the sign-ins Pi keeps for its models (Settings, "Model provider"), found among what
// reaches a new session's agents at Pi and followed there, so one made, renewed, switched off or deleted counts at once.
// Studio keeps none: `token` asks the provider for this one request's token, and Pi renews it when it ran out. Of what a
// token says, only ChatGPT's plan and account are read here, never kept beside it and never logged.
import {
	type Context,
	type Ctx,
	type Host,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	type ThingId,
	type Watchable,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { BuiltInModelProvider } from "@earendil-works/pi-roam/v1/providers";
import type { SignInService, SignInStatus, SignIns } from "./contract.ts";
import { studioPlugin } from "./plugin.ts";
import { signInKind as kindOf, SERVICES } from "./sign-in-kinds.ts";

export const NO_SIGN_INS: SignIns = { grok: { state: "none" }, chatgpt: { state: "none" } };

/** The plans of ChatGPT whose sign-in makes no pictures (OpenAI's pricing page, "image generation"). */
const NO_PICTURES: readonly string[] = ["free", "guest"];

/** What the agents get at Pi, by thing (`givesTo`): what is read of each. */
type Answers = Readonly<
	Record<string, { readonly kind: KindName; readonly ticks: readonly string[]; readonly depth: number }>
>;

type Provider = Reference<BuiltInModelProvider["contract"]>;
type Info = { readonly method: string; readonly status: string };
type Held = {
	readonly thing: ThingId;
	readonly service: SignInService;
	readonly ref: Provider;
	info: Info | undefined;
};

/** What a request to a subscription carries. */
export type SignInToken = { readonly token: string; readonly account?: string };

/** Follows the sign-ins and publishes how each subscription stands (see the file's head). */
export class SignInHolding {
	readonly #host: Host<PiRoamPrincipal>;
	readonly #out: Writable<SignIns>;
	readonly #context: Context;
	readonly #held = new Map<ThingId, Held>();
	/** The things given, nearest first. */
	#order: readonly ThingId[] = [];
	/** Counts the looks, so that an older look's answer never replaces a newer one's. */
	#looks = 0;
	#ended = false;

	constructor(host: Host<PiRoamPrincipal>, out: Writable<SignIns>, context: Context) {
		this.#host = host;
		this.#out = out;
		this.#context = context;
	}

	/** Holds what `answers` give: the two kinds' providers with Use. */
	sync(answers: Answers): void {
		if (this.#ended) return;
		const given = Object.entries(answers)
			.filter(([, { ticks }]) => ticks.includes("use"))
			.sort(([a, one], [b, other]) => one.depth - other.depth || (a < b ? -1 : 1))
			.flatMap(([thing, { kind }]) => {
				const service = SERVICES.find((each) => kindOf(each).name === kind);
				return service === undefined ? [] : [{ thing: thing as ThingId, service }];
			});
		this.#order = given.map(({ thing }) => thing);
		for (const [thing, { ref }] of this.#held) {
			if (this.#order.includes(thing)) continue;
			ref.release();
			this.#held.delete(thing);
		}
		for (const { thing, service } of given) if (!this.#held.has(thing)) this.#hold(thing, service);
		void this.#look();
	}

	release(): void {
		this.#ended = true;
		for (const { ref } of this.#held.values()) ref.release();
		this.#held.clear();
	}

	/** This request's token of `service`; refused in words for the person when there is none. */
	async token(service: SignInService, ctx: Ctx<PiRoamPrincipal>): Promise<SignInToken> {
		const chosen = this.#chosen(service);
		if (chosen === undefined) throw signInNeeded(service);
		try {
			return read(service, await authorized(chosen, ctx));
		} catch (error) {
			void this.#look();
			throw codeOf(error)?.endsWith("sign-in-again") === true ? signInNeeded(service) : cannotUse(service);
		}
	}

	/** Looks again at how each stands. */
	refresh(): Promise<void> {
		return this.#look();
	}

	#hold(thing: ThingId, service: SignInService): void {
		const ref = this.#host.hold(kindOf(service).contract, { workspace: PI_WORKSPACE, thing }, this.#context);
		const held: Held = { thing, service, ref, info: undefined };
		this.#held.set(thing, held);
		const seen = (info: Info | undefined) => {
			if (this.#ended) return;
			held.info = info;
			void this.#look();
		};
		(ref.info as Watchable<Info>).watch(this.#context).then(
			(watch) => {
				if (this.#ended) return;
				seen(watch.value);
				watch.start(async (call) => seen(call.kind === "value" ? call.value : undefined));
			},
			() => seen(undefined),
		);
	}

	/** The nearest subscription sign-in of `service`: one that works before one that needs a sign-in again. */
	#chosen(service: SignInService): Held | undefined {
		const all = this.#order.flatMap((thing) => {
			const held = this.#held.get(thing);
			return held?.service === service && held.info?.method === "oauth" ? [held] : [];
		});
		return all.find(({ info }) => info?.status === "signedIn") ?? all[0];
	}

	async #look(): Promise<void> {
		const mine = ++this.#looks;
		const [grok, chatgpt] = await Promise.all(SERVICES.map((service) => this.#statusOf(service)));
		if (this.#ended || mine !== this.#looks) return;
		const next: SignIns = { grok: grok!, chatgpt: chatgpt! };
		if (JSON.stringify(next) !== JSON.stringify(this.#out.value)) this.#out.set(next);
	}

	async #statusOf(service: SignInService): Promise<SignInStatus> {
		const chosen = this.#chosen(service);
		if (chosen === undefined) return { state: "none" };
		const { thing } = chosen;
		if (chosen.info?.status !== "signedIn") return { state: "again", thing };
		try {
			const token = await this.#host.root((ctx) => authorized(chosen, ctx), this.#context);
			const plan = service === "chatgpt" ? claimsOf(token)?.plan : undefined;
			if (plan === undefined) return { state: "ready", thing };
			return { state: NO_PICTURES.includes(plan) ? "plan" : "ready", plan, thing };
		} catch (error) {
			const code = codeOf(error);
			if (code?.endsWith("sign-in-again") === true) return { state: "again", thing };
			// Its address or headers were changed in Settings: such a provider answers for its own chat models only.
			if (code?.endsWith("needs-model") === true) return { state: "custom", thing };
			// No answer just now (no network): it stands as Pi says, and a request that needs it says what is wrong.
			return { state: "ready", thing };
		}
	}
}

async function authorized({ ref }: Held, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const answer = await ref.authorize!({}, ctx);
	const token = answer.auth.apiKey ?? bearerOf(answer.auth.headers ?? {});
	if (token === undefined) throw new PluginError(studioPlugin.id("no-token"), "studio: the sign-in gave no token");
	return token;
}

function bearerOf(headers: Readonly<Record<string, string | null>>): string | undefined {
	const said = Object.entries(headers).find(([name]) => name.toLowerCase() === "authorization")?.[1];
	return said?.startsWith("Bearer ") === true ? said.slice("Bearer ".length) : undefined;
}

function read(service: SignInService, token: string): SignInToken {
	const account = service === "chatgpt" ? claimsOf(token)?.account : undefined;
	return { token, ...(account === undefined ? {} : { account }) };
}

/** What a ChatGPT token says of its account: read, not verified (the service does that). */
export function claimsOf(token: string): { readonly plan?: string; readonly account?: string } | undefined {
	try {
		const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<
			string,
			{ readonly chatgpt_plan_type?: unknown; readonly chatgpt_account_id?: unknown } | undefined
		>;
		const auth = claims["https://api.openai.com/auth"];
		return {
			...(typeof auth?.chatgpt_plan_type === "string" ? { plan: auth.chatgpt_plan_type } : {}),
			...(typeof auth?.chatgpt_account_id === "string" ? { account: auth.chatgpt_account_id } : {}),
		};
	} catch {
		return undefined;
	}
}

const NAMES = { grok: "Grok", chatgpt: "ChatGPT" } as const;

const signInNeeded = (service: SignInService) =>
	new PluginError(studioPlugin.id("sign-in"), `Sign in to ${NAMES[service]} again in Studio's settings, then retry.`);
const cannotUse = (service: SignInService) =>
	new PluginError(studioPlugin.id("sign-in"), `Pi could not use your ${NAMES[service]} sign-in just now. Try again.`);

function codeOf(error: unknown): string | undefined {
	const code = (error as { readonly code?: unknown } | null)?.code;
	return typeof code === "string" ? code : undefined;
}
