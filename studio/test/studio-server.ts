// A real server with the studio and the Secrets plugin over a fnox of the tests' own, a fake provider beside it, and what
// the tests ask of them.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { inEnvironment, type Scratch, scratch } from "../../fnox-secrets/test/scratch.ts";
import { type StudioConfig, type StudioId, StudioKind } from "../contract.ts";
import { API_PATH } from "../own.ts";
import { type FakeProvider, fakeProvider } from "./fake-provider.ts";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The Secrets plugin, where the keys are. */
export const SECRETS = fileURLToPath(new URL("../../fnox-secrets/", import.meta.url));

/** The name of the fake service's key. */
export const FAKE_KEY = "STUDIO_OPENAI_COMPAT_KEY_FAKE";

/** The key the tests store; nothing but the fake provider may ever see it. */
export const KEY = "sk-test-5f0c9d2ab7";

export type Studio = {
	readonly t: TestServer;
	readonly fake: FakeProvider;
	readonly owner: PagePerson;
	readonly studio: StudioId;
	/** The fnox the keys are in. */
	readonly secrets: Scratch;
	/** Saves key `name` as a terminal does, and has Studio look. */
	setKey(name: string, value: string): Promise<void>;
	/** Holds the studio as `person` for `use`. */
	as<T>(
		person: PagePerson,
		use: (studio: Reference<typeof StudioKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T>;
	/** A request of the API as `person`. */
	api(
		person: PagePerson | undefined,
		method: string,
		path: string,
		body?: unknown,
		headers?: object,
	): Promise<Response>;
	/** The engine's process id now, `undefined` for none. */
	engine(): Promise<number | undefined>;
	close(): Promise<void>;
};

/** Starts one whose compatible service `fake` is the fake provider, its key stored unless `key` is `null`. */
export async function studioServer({
	key = KEY,
	video,
	prepare,
	plugins = [],
}: {
	readonly key?: string | null;
	readonly video?: Buffer;
	readonly prepare?: (t: TestServer) => Promise<void>;
	readonly plugins?: readonly string[];
} = {}): Promise<Studio> {
	const fake = await fakeProvider(0, video);
	const secrets = await scratch();
	if (key !== null) await secrets.fnox(["set", "-g", FAKE_KEY], key);
	const restore = inEnvironment({ ...secrets.env, STUDIO_SUBSCRIPTIONS_AT: new URL(fake.base).origin });
	let t: TestServer;
	try {
		t = await testServer({ plugins: [ROOT, SECRETS, TEST_MODEL_PROVIDER, ...plugins] }, context);
	} catch (error) {
		restore();
		await Promise.all([fake.close(), secrets.close()]);
		throw error;
	}
	// Whatever fails from here on, both servers close: one left open keeps the test's process alive for good.
	let closed: Promise<void> | undefined;
	const close = () => {
		closed ??= ended();
		return closed;
	};
	const ended = async () => {
		try {
			await t.close(context);
		} finally {
			restore();
			await Promise.all([fake.close(), secrets.close()]);
		}
	};
	try {
		return await setUp(t, fake, secrets, prepare, close);
	} catch (error) {
		await close();
		throw error;
	}
}

async function setUp(
	t: TestServer,
	fake: FakeProvider,
	secrets: Scratch,
	prepare: ((t: TestServer) => Promise<void>) | undefined,
	close: () => Promise<void>,
): Promise<Studio> {
	await prepare?.(t);
	const owner = await machineOwner(t, context);
	const studio = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: StudioKind.name });
		return (await until(one.thing, (id) => id !== "", within("the studio", ctx))) as StudioId;
	}, context);
	const as: Studio["as"] = async (person, use) => {
		const client = await t.client(person, context);
		try {
			return await client.root(
				async (ctx) => use(await ctx.get(StudioKind.contract, { workspace: PI_WORKSPACE, thing: studio }), ctx),
				context,
			);
		} finally {
			await client.close(context);
		}
	};
	const config: StudioConfig = {
		openrouterBaseURL: fake.base,
		channels: [{ id: "fake", label: "Fake", baseURL: fake.base, models: ["paint-1"] }],
	};
	await as(owner, async (ref, ctx) => {
		await ref.configure!({ patch: config }, ctx);
		await ref.lookAgain!({}, ctx);
	});
	return {
		t,
		fake,
		owner,
		studio,
		secrets,
		setKey: async (name, value) => {
			await secrets.fnox(["set", "-g", name], value);
			await as(owner, (ref, ctx) => ref.lookAgain!({}, ctx));
		},
		as,
		api: (person, method, path, body, headers = {}) =>
			fetch(`http://127.0.0.1:${t.port}${API_PATH}${path}`, {
				method,
				headers: {
					...(person === undefined ? {} : { authorization: `Bearer ${t.token(person)}` }),
					...(body === undefined || body instanceof Uint8Array ? {} : { "content-type": "application/json" }),
					...headers,
				},
				...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
			} as RequestInit),
		engine: () => engineOf(t.dataDir),
		close,
	};
}

/** The engine whose library is below `dataDir`, by its environment. */
export async function engineOf(dataDir: string): Promise<number | undefined> {
	for (const pid of await readdir("/proc")) {
		if (!/^\d+$/.test(pid)) continue;
		const environment = await readFile(`/proc/${pid}/environ`, "utf8").catch(() => "");
		if (!environment.includes(`STUDIO_ROOT=${dataDir}`)) continue;
		// A process it started inherits its environment: the engine is the one running the bundle.
		if ((await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")).includes("engine.generated.mjs"))
			return Number(pid);
	}
	return undefined;
}

/** `read` again until `good`, for what only the engine knows. */
export async function eventually<T>(read: () => Promise<T>, good: (value: T) => boolean, ms = 20_000): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const value = await read();
		if (good(value)) return value;
		if (Date.now() > end) throw new Error(`still ${JSON.stringify(value)} after ${ms} ms`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
