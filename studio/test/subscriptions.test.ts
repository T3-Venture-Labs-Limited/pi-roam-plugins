// The subscriptions, over Pi's own sign-ins on a real server: how each stands as it is made, renewed and deleted, that its
// token goes to its own service for one request and stays nowhere, that what is included is tried first and never swapped
// for what costs, and Grok's pictures, clips and speech and ChatGPT's pictures from the request to the gallery.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { tracesOf } from "../../fnox-secrets/test/traces.ts";
import type { SignInService, SignInStatus } from "../contract.ts";
import { madeUpToken, signIn, signInServices } from "./sign-in.ts";
import { eventually, FAKE_KEY, KEY, type Studio, studioServer } from "./studio-server.ts";

const GROK = "grok-token-live";
const IMAGE = "grok-sub:grok-imagine-image-2.0";
let clip: Buffer;
let s: Studio;
let services: ReturnType<typeof signInServices>;
before(async () => {
	const file = join("/tmp", `studio-subscriptions-${process.pid}.mp4`);
	const source = "testsrc=duration=1:size=64x48:rate=5";
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", source, "-pix_fmt", "yuv420p", file]);
	clip = await readFile(file);
});
beforeEach(() => {
	services = signInServices();
});
afterEach(async () => {
	await s?.close();
	services.end();
});

type Job = {
	id: string;
	state: string;
	assetIds: string[];
	costUsd?: number;
	error?: { kind: string; message: string };
};

/** How `service` stands once `good`. */
const standing = (service: SignInService, good: (status: SignInStatus) => boolean): Promise<SignInStatus> =>
	s.as(s.owner, async (studio, ctx) => {
		await studio.lookAgain!({}, ctx);
		return (await until(studio.signIns!, (all) => good(all[service]), within(`${service}'s state`, ctx)))[service];
	});
const ready = (service: SignInService) => standing(service, ({ state }) => state === "ready");
async function submit(request: object): Promise<{ status: number; job?: Job; message?: string }> {
	const answer = await s.api(s.owner, "POST", "/jobs", { inputs: {}, params: {}, ...request });
	return { status: answer.status, ...((await answer.json()) as object) };
}
const ended = (id: string): Promise<Job> =>
	eventually(
		async () => ((await (await s.api(s.owner, "GET", `/jobs/${id}`)).json()) as { job: Job }).job,
		({ state }) => ["succeeded", "failed", "canceled", "needs_attention"].includes(state),
		40_000,
	);
async function run(request: object): Promise<Job> {
	const { job, message } = await submit(request);
	assert.ok(job, message);
	return ended(job.id);
}
const models = async (all = false) => {
	const { models: list } = (await (await s.api(s.owner, "GET", "/models")).json()) as {
		models: { id: string; provider: string; params: { key: string; values?: string[] }[] }[];
	};
	const { providers } = (await (await s.api(s.owner, "GET", "/providers")).json()) as {
		providers: { id: string; configured: boolean }[];
	};
	const usable = new Set(providers.filter(({ configured }) => configured).map(({ id }) => id));
	return all ? list : list.filter(({ provider }) => usable.has(provider));
};
const askedAt = (path: string) => s.fake.asked.filter((each) => each.path === path);

it("follows a sign-in as it is made and deleted, and keeps its token nowhere", async () => {
	s = await studioServer({ key: null });
	assert.deepEqual(await standing("grok", () => true), { state: "none" });
	assert.deepEqual(await models(), []);
	assert.equal((await submit({ op: "generate", modelId: IMAGE, prompt: "x" })).status, 401);
	const thing = await signIn(s.t, s.owner, "grok");
	assert.deepEqual(await ready("grok"), { state: "ready", thing });
	const job = await run({ op: "generate", modelId: IMAGE, prompt: "a harbour", params: { aspect_ratio: "16:9" } });
	assert.equal(job.state, "succeeded", JSON.stringify(job.error));
	assert.equal(job.costUsd, undefined, "included: it has no price");
	const [asked] = askedAt("/xai/v1/images/generations");
	assert.equal(asked!.key, GROK);
	assert.deepEqual(asked!.body, {
		model: "grok-imagine-image-2.0",
		prompt: "a harbour",
		response_format: "b64_json",
		aspect_ratio: "16:9",
		resolution: "1k",
		quality: "medium",
	});
	assert.deepEqual(await tracesOf(GROK, s.t.dataDir), []);
	assert.ok(!JSON.stringify(s.t.errors).includes(GROK));
	await s.t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		await things.remove({ thing }, ctx);
	}, context);
	await standing("grok", ({ state }) => state === "none");
	assert.deepEqual(await models(), []);
});

it("asks for a new sign-in once Pi can't renew it, and says so on the job that needed it", async () => {
	services.tokens.expiresIn = 1;
	s = await studioServer({ key: null });
	await signIn(s.t, s.owner, "grok");
	await ready("grok");
	services.tokens.refuse = true;
	const { status, message } = await submit({ op: "generate", modelId: IMAGE, prompt: "x" });
	if (status === 202) {
		const job = await eventually(
			async () => ((await (await s.api(s.owner, "GET", "/jobs")).json()) as { jobs: Job[] }).jobs[0]!,
			({ state }) => state === "needs_attention",
		);
		assert.match(job.error!.message, /Sign in to Grok again/);
	} else assert.match(message!, /Sign in to Grok/);
	await standing("grok", ({ state }) => state === "again");
	assert.equal(askedAt("/xai/v1/images/generations").length, 0);
});

it("offers ChatGPT's pictures on Plus, and says why not on Free", async () => {
	services.tokens.chatgpt = madeUpToken("free");
	s = await studioServer({ key: null });
	await signIn(s.t, s.owner, "chatgpt");
	const free = await standing("chatgpt", ({ state }) => state === "plan");
	assert.equal(free.plan, "free");
	assert.deepEqual(await models(), []);
	await s.close();

	services.tokens.chatgpt = madeUpToken("plus");
	s = await studioServer({ key: null });
	await signIn(s.t, s.owner, "chatgpt");
	assert.equal((await ready("chatgpt")).plan, "plus");
	assert.deepEqual(
		(await models()).map(({ id }) => id),
		["chatgpt-sub:gpt-image-2.6-flare"],
	);
	const made = await run({ op: "generate", modelId: "chatgpt-sub:gpt-image-2.6-flare", prompt: "a kite" });
	assert.equal(made.state, "succeeded", JSON.stringify(made.error));
	const [asked] = askedAt("/chatgpt/images/generations");
	assert.deepEqual([asked!.key, asked!.account], [services.tokens.chatgpt, "acc-made-up"]);
	const edit = {
		op: "edit",
		modelId: "chatgpt-sub:gpt-image-2.6-flare",
		prompt: "at night",
		inputs: { source: { assetId: made.assetIds[0] } },
	};
	assert.equal((await run(edit)).state, "succeeded");
	const sent = askedAt("/chatgpt/images/edits")[0]!.body as { images: { image_url: string }[] };
	assert.match(sent.images[0]!.image_url, /^data:image\/png;base64,/);
	assert.deepEqual(await tracesOf(services.tokens.chatgpt, s.t.dataDir), []);
	s.fake.refuse = { status: 404, message: "Not Found" };
	const closed = await run({ op: "generate", modelId: "chatgpt-sub:gpt-image-2.6-flare", prompt: "x" });
	assert.equal(closed.state, "failed");
	assert.match(closed.error!.message, /no longer takes pictures this way/);
});

it("tries what is included first, and never swaps it for what costs", async () => {
	s = await studioServer();
	await signIn(s.t, s.owner, "grok");
	await ready("grok");
	s.fake.refuse = { status: 403, message: "You have run out of credits. TOKEN" };
	const job = await run({ op: "generate", modelId: IMAGE, prompt: "x" });
	assert.equal(job.state, "needs_attention");
	assert.equal(job.error!.kind, "quota");
	assert.match(job.error!.message, /allowance is used up\. Nothing was charged/);
	assert.ok(!job.error!.message.includes(GROK), "the token is taken out of the service's words");
	assert.ok(!s.fake.asked.some(({ key }) => key === KEY), `${FAKE_KEY} was not used`);
	// The settings' address is the key's: the sign-in goes to its own.
	await s.as(s.owner, (studio, ctx) => studio.configure!({ patch: { xaiBaseURL: `${s.fake.base}/elsewhere` } }, ctx));
	s.fake.refuse = undefined;
	assert.equal((await run({ op: "generate", modelId: IMAGE, prompt: "x" })).state, "succeeded");
	assert.ok(!s.fake.asked.some(({ path }) => path.includes("elsewhere")));
});

it("makes a clip with Grok once, though the engine is killed while it waits, and changes it", async () => {
	s = await studioServer({ key: null, video: clip });
	await signIn(s.t, s.owner, "grok");
	await ready("grok");
	const picture = (await run({ op: "generate", modelId: IMAGE, prompt: "x" })).assetIds[0];
	s.fake.videoDone = false;
	const { job } = await submit({
		op: "animate",
		modelId: "grok-sub:grok-imagine-video-1.5",
		prompt: "waves",
		inputs: { firstFrame: { assetId: picture }, lastFrame: { assetId: picture } },
		params: { duration: 5, resolution: "480p" },
	});
	await eventually(
		async () => ((await (await s.api(s.owner, "GET", `/jobs/${job!.id}`)).json()) as { job: Job }).job.state,
		(state) => state === "running",
	);
	process.kill((await s.engine())!, "SIGKILL");
	s.fake.videoDone = true;
	const done = await ended(job!.id);
	assert.equal(done.state, "succeeded", JSON.stringify(done.error));
	const [asked, ...more] = askedAt("/xai/v1/videos/generations");
	assert.equal(more.length, 0, "asked for once");
	const body = asked!.body as Record<string, { url: string }>;
	assert.match(body.image!.url, /^data:image/);
	assert.match(body.last_frame!.url, /^data:image/);
	assert.equal(askedAt("/clip.mp4")[0]!.key, "", "the token isn't sent to the file's address");
	const video = { video: { assetId: done.assetIds[0] } };
	const change = { op: "restyle", modelId: "grok-sub:grok-imagine-video/edit", prompt: "as a drawing", inputs: video };
	assert.equal((await run(change)).state, "succeeded");
	const extend = { op: "extend", modelId: "grok-sub:grok-imagine-video/extend", prompt: "it rains", inputs: video };
	assert.equal((await run(extend)).state, "succeeded");
	assert.match((askedAt("/xai/v1/videos/edits")[0]!.body as typeof body).video!.url, /^data:video\/mp4/);
	assert.equal((askedAt("/xai/v1/videos/extensions")[0]!.body as { duration: number }).duration, 6);
});

it("speaks a text, keeps it as a recording, and takes no recording for a picture", async () => {
	s = await studioServer({ key: null });
	await signIn(s.t, s.owner, "grok");
	await ready("grok");
	const voice = (await models()).find(({ id }) => id === "grok-sub:tts")!;
	assert.deepEqual(voice.params.find(({ key }) => key === "voice")!.values, ["eve", "castor"]);
	const speak = { op: "speak", modelId: "grok-sub:tts", prompt: "Welcome to Paris.", params: { voice: "castor" } };
	const job = await run(speak);
	assert.equal(job.state, "succeeded", JSON.stringify(job.error));
	assert.deepEqual(askedAt("/xai/v1/tts")[0]!.body, {
		text: "Welcome to Paris.",
		voice_id: "castor",
		language: "auto",
		output_format: { codec: "mp3", sample_rate: 44100, bit_rate: 128000 },
	});
	const found = (await (await s.api(s.owner, "GET", "/assets?kind=audio&q=paris")).json()) as {
		items: { id: string; mime: string; ext: string; durationMs: number }[];
	};
	assert.equal(found.items.length, 1);
	const [asset] = found.items;
	assert.deepEqual([asset!.mime, asset!.ext], ["audio/mpeg", "mp3"]);
	assert.ok(asset!.durationMs > 1900 && asset!.durationMs < 2200, String(asset!.durationMs));
	const part = await s.api(s.owner, "GET", `/assets/${asset!.id}/file`, undefined, { range: "bytes=0-9" });
	assert.deepEqual([part.status, part.headers.get("content-type")], [206, "audio/mpeg"]);
	const wrong = await submit({
		op: "edit",
		modelId: IMAGE,
		prompt: "x",
		inputs: { source: { assetId: asset!.id } },
	});
	assert.match(wrong.message!, /recording can't be used/);
	const long = await submit({ ...speak, prompt: "a".repeat(60_001) });
	assert.match(long.message!, /60001 characters; one recording takes at most 60000/);
	assert.equal(askedAt("/xai/v1/tts").length, 1, "nothing was sent for either");
});
