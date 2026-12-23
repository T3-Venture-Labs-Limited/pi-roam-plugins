// The studio on a real server, its engine a real process, the paid services a fake on this machine: a composer's job to
// its picture, who may ask at all, a key that goes in and never comes out, an engine killed in the middle of a video,
// uploads, masks and archives, the import, and nothing left behind.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { OwnSecrets } from "../../fnox-secrets/own.ts";
import { inEnvironment } from "../../fnox-secrets/test/scratch.ts";
import { tracesOf } from "../../fnox-secrets/test/traces.ts";
import { png } from "./fake-provider.ts";
import { engineOf, eventually, FAKE_KEY, KEY, type Studio, studioServer } from "./studio-server.ts";

let s: Studio;
afterEach(() => s?.close());

const PAINT = "openai-compat:fake/paint-1";
type Job = {
	id: string;
	state: string;
	assetIds: string[];
	costUsd?: number;
	error?: { kind: string; message: string };
};

/** Submits a request as the owner and waits for its job's end. */
async function run(request: object): Promise<Job> {
	const answer = await s.api(s.owner, "POST", "/jobs", { inputs: {}, params: {}, ...request });
	const { job } = (await answer.json()) as { job: Job };
	assert.equal(answer.status, 202, JSON.stringify(job));
	return ended(job.id);
}
const ended = (id: string): Promise<Job> =>
	eventually(
		async () => ((await (await s.api(s.owner, "GET", `/jobs/${id}`)).json()) as { job: Job }).job,
		({ state }) => ["succeeded", "failed", "canceled", "needs_attention"].includes(state),
		40_000,
	);

it("makes a picture with a stored key, tells open pages, and serves its bytes with ranges", async () => {
	s = await studioServer();
	const frames: string[] = [];
	await s.as(s.owner, async (studio, ctx) => {
		await studio.frames!.on(({ value }) => frames.push((value as { event: string }).event), ctx);
		const job = await run({ op: "generate", modelId: PAINT, prompt: "a harbour" });
		assert.equal(job.state, "succeeded");
		assert.equal(s.fake.asked.find(({ path }) => path === "/v1/images/generations")?.key, KEY);
		await eventually(async () => frames.includes("asset") && frames.includes("job"), Boolean);
		const [asset] = job.assetIds;
		const whole = await s.api(s.owner, "GET", `/assets/${asset}/file`);
		assert.equal(whole.headers.get("content-type"), "image/png");
		assert.match(whole.headers.get("content-security-policy") ?? "", /sandbox/);
		const bytes = Buffer.from(await whole.arrayBuffer());
		const part = await s.api(s.owner, "GET", `/assets/${asset}/file`, undefined, { range: "bytes=8-23" });
		assert.equal(part.status, 206);
		assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(8, 24));
		const thumb = await s.api(s.owner, "GET", `/assets/${asset}/thumb?w=320`);
		assert.equal(thumb.headers.get("content-type"), "image/webp");
		const found = (await (await s.api(s.owner, "GET", "/assets?q=harbour")).json()) as { total: number };
		assert.equal(found.total, 1);
	});
});

it("answers 403 on every route to whoever has no role on it, and lets a person in by a role on the studio", async () => {
	s = await studioServer();
	const { t } = s;
	const [asset] = (await run({ op: "generate", modelId: PAINT, prompt: "a secret" })).assetIds;
	// Ann takes part in the whole Pi, Bob has no role anywhere.
	const ann = await person(t, { name: "Ann" }, context);
	const bob = await person(t, { name: "Bob" }, context);
	const client = await t.client(s.owner, context);
	const share = <T>(use: Parameters<typeof client.root<T>>[0]) => client.root(use, context);
	await share(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
		await place.setRole({ party: { kind: "person", person: ann.person }, role: "participant" }, ctx);
	});
	const routes: [string, string, unknown?][] = [
		["GET", "/assets"],
		["GET", `/assets/${asset}`],
		["GET", `/assets/${asset}/file`],
		["GET", `/assets/${asset}/thumb`],
		["GET", `/assets/${asset}/lineage`],
		["PATCH", `/assets/${asset}`, { favorite: true }],
		["DELETE", `/assets/${asset}`],
		["POST", `/assets/${asset}/tags`, { add: ["x"] }],
		["POST", "/assets/zip", { ids: [asset] }],
		["POST", "/assets/import", png(4, 4, [1, 2, 3])],
		["POST", `/masks?source=${asset}`, png(4, 4, [1, 2, 3])],
		["GET", "/jobs"],
		["POST", "/jobs", { op: "generate", modelId: PAINT, prompt: "x", inputs: {}, params: {} }],
		["POST", "/estimate", {}],
		["GET", "/models"],
		["GET", "/providers"],
		["GET", "/spend"],
		["GET", "/stats"],
		["GET", "/tags"],
		["GET", "/collections"],
		["GET", "/settings"],
		["PUT", "/settings", { "agent.capture": "0" }],
		["GET", "/hyperframes/status"],
		["POST", "/hyperframes/open", {}],
		["GET", "/nothing"],
		["POST", "/../../internal/tool", {}],
	];
	const asked = s.fake.asked.length;
	for (const who of [undefined, ann, bob]) {
		for (const [method, path, body] of routes) {
			const { status } = await s.api(who, method, path, body);
			// Nobody signed in is refused before any route; the odd path is no route at all.
			const right = path.includes("..") ? [401, 403, 404] : who === undefined ? [401, 403] : [403];
			assert.ok(right.includes(status), `${who?.name ?? "nobody"} ${method} ${path}: ${status}`);
		}
	}
	assert.equal(s.fake.asked.length, asked, "nothing was asked of a provider");
	// The engine's own calls are no route, for the owner neither; a request of another site changes nothing.
	assert.equal((await s.api(s.owner, "GET", "/internal/import?from=/")).status, 404);
	assert.equal(
		(await s.api(s.owner, "DELETE", `/assets/${asset}`, undefined, { origin: "https://evil.example" })).status,
		403,
	);
	await share(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
		await place.setRole({ thing: s.studio, party: { kind: "person", person: bob.person }, role: "editor" }, ctx);
	});
	assert.equal((await s.api(bob, "GET", "/assets")).status, 200, "Bob has a role on the studio");
	// A role on it opens the workbench, never the keys.
	await s.as(bob, async (studio) => {
		assert.equal(studio.keys, undefined);
		assert.equal(studio.config, undefined);
	});
});

describe("a key", () => {
	it("is read from Secrets for each use, shown by name, and gone once it is deleted there", async () => {
		// The server's environment is no second place for a key.
		process.env.OPENAI_API_KEY = "sk-from-the-environment";
		try {
			s = await studioServer();
		} finally {
			delete process.env.OPENAI_API_KEY;
		}
		await s.as(s.owner, async (studio, ctx) => {
			assert.deepEqual(await until(studio.keys!, (names) => names.length > 0, ctx), [FAKE_KEY]);
			// A key goes with each request to an address: only https, or this machine.
			await assert.rejects(studio.configure!({ patch: { openaiBaseURL: "http://plain.example/v1" } }, ctx));
		});
		for (const path of ["/providers", "/models", "/settings", "/jobs"]) {
			assert.ok(!(await (await s.api(s.owner, "GET", path)).text()).includes(KEY), path);
		}
		assert.equal((await run({ op: "generate", modelId: PAINT, prompt: "x" })).state, "succeeded");
		for (const word of [KEY, "sk-from-the-environment"]) assert.deepEqual(await tracesOf(word, s.t.dataDir), []);
		assert.ok(!JSON.stringify(s.t.errors).includes(KEY));
		await s.secrets.fnox(["remove", "-g", FAKE_KEY]);
		await s.as(s.owner, async (studio, ctx) => {
			await studio.lookAgain!({}, ctx);
			assert.deepEqual(await until(studio.keys!, (names) => names.length === 0, ctx), []);
		});
		const refused = await s.api(s.owner, "POST", "/jobs", {
			op: "generate",
			modelId: PAINT,
			prompt: "x",
			inputs: {},
			params: {},
		});
		assert.equal(refused.status, 401);
	});

	it("saved in the Secrets list counts at once, and tells open pages", async () => {
		s = await studioServer({ key: null });
		const frames: string[] = [];
		await s.as(s.owner, async (studio, ctx) => {
			await studio.frames!.on(({ value }) => frames.push((value as { event: string }).event), ctx);
			const client = await s.t.client(s.owner, context);
			await client.root(async (own) => {
				const save = { name: FAKE_KEY, value: KEY, description: "", replace: false };
				await (await own.get(OwnSecrets, {})).save(save, own);
			}, context);
			await client.close(context);
			assert.deepEqual(await until(studio.keys!, (names) => names.length > 0, ctx), [FAKE_KEY]);
		});
		await eventually(async () => frames.includes("models"), Boolean);
		assert.equal((await run({ op: "generate", modelId: PAINT, prompt: "x" })).state, "succeeded");
	});

	it("that is there but can't be opened leaves the job waiting, with the reason", async () => {
		s = await studioServer();
		await s.api(s.owner, "GET", "/stats");
		const locked = inEnvironment({ FNOX_AGE_KEY_FILE: "/nowhere/key.txt" });
		try {
			const job = await run({ op: "generate", modelId: PAINT, prompt: "x" });
			assert.equal(job.state, "needs_attention");
			assert.match(job.error!.message, /can't be read: .*(decrypt|locked)/);
		} finally {
			locked();
		}
	});

	it("the provider refuses leaves the job waiting for the person", async () => {
		s = await studioServer({ key: "wrong" });
		const job = await run({ op: "generate", modelId: PAINT, prompt: "x" });
		assert.equal(job.state, "needs_attention");
		assert.ok(!JSON.stringify(job).includes("wrong"));
	});
});

it("goes on with a running video after its engine was killed, without asking for it twice", async () => {
	const file = join("/tmp", `studio-test-${process.pid}.mp4`);
	execFileSync("ffmpeg", [
		"-y",
		"-v",
		"error",
		"-f",
		"lavfi",
		"-i",
		"testsrc=duration=1:size=64x48:rate=5",
		"-pix_fmt",
		"yuv420p",
		file,
	]);
	s = await studioServer({ video: await readFile(file) });
	await s.setKey("OPENROUTER_API_KEY", KEY);
	s.fake.videoDone = false;
	const answer = await s.api(s.owner, "POST", "/jobs", {
		op: "generate",
		modelId: "openrouter:google/veo-3.1-fast",
		prompt: "waves",
		inputs: {},
		params: {},
	});
	const { job } = (await answer.json()) as { job: Job };
	assert.equal(answer.status, 202, JSON.stringify(job));
	await eventually(
		async () => ((await (await s.api(s.owner, "GET", `/jobs/${job.id}`)).json()) as { job: Job }).job.state,
		(state) => state === "running",
	);
	const before = (await s.engine())!;
	process.kill(before, "SIGKILL");
	s.fake.videoDone = true;
	const done = await ended(job.id);
	assert.equal(done.state, "succeeded");
	assert.notEqual(await s.engine(), before);
	assert.equal(s.fake.asked.filter(({ path }) => path === "/v1/videos").length, 1, "submitted once");
	assert.equal(done.costUsd, 0.4);
	const poster = await s.api(s.owner, "GET", `/assets/${done.assetIds[0]}/poster`);
	assert.equal(poster.headers.get("content-type"), "image/jpeg");
});

it("takes an upload and a mask, repaints with it, and packs a ZIP", async () => {
	s = await studioServer();
	const up = await s.api(s.owner, "POST", "/assets/import?title=Pier", png(64, 48, [10, 120, 200]), {
		"content-type": "image/png",
	});
	assert.equal(up.status, 201);
	const { asset } = (await up.json()) as { asset: { id: string; width: number } };
	assert.equal(asset.width, 64);
	assert.equal(
		(await s.api(s.owner, "POST", "/assets/import", Buffer.from("<html>"), { "content-type": "image/png" })).status,
		400,
	);
	const mask = await s.api(s.owner, "POST", `/masks?source=${asset.id}`, png(64, 48, [255, 255, 255]), {
		"content-type": "image/png",
	});
	assert.equal(mask.status, 201);
	const zip = await s.api(s.owner, "POST", "/assets/zip", { ids: [asset.id] });
	assert.equal(zip.headers.get("content-type"), "application/zip");
	const bytes = Buffer.from(await zip.arrayBuffer());
	assert.equal(bytes.readUInt32LE(0), 0x04034b50);
	assert.ok(bytes.includes("pier.png"));
});

it("imports ohmydsh's library from this machine's home, and only what is missing", async () => {
	// A library as ohmydsh keeps one: another studio's own.
	const old = await mkdtemp(join(tmpdir(), "studio-old-"));
	s = await studioServer();
	for (const [title, at] of [
		["Lantern", 1],
		["Heron", 90],
	] as const) {
		await s.api(s.owner, "POST", `/assets/import?title=${title}`, png(16, 12, [at, 90, 90]), {
			"content-type": "image/png",
		});
	}
	await cp(join(s.t.dataDir, "plugin-data", "superdao.studio"), old, {
		recursive: true,
		filter: (path) => !path.includes("engine."),
	});
	await s.close();
	s = await studioServer({ prepare: (t) => cp(old, join(t.home, ".dsh", "studio"), { recursive: true }) });
	await s.as(s.owner, async (studio, ctx) => {
		const preview = await studio.importPreview!({}, ctx);
		assert.deepEqual([preview?.source.assets, preview?.here.assets], [2, 0]);
		const { added, after, missingFiles } = await studio.importLibrary!({}, ctx);
		assert.deepEqual([added, after.assets, missingFiles], [2, 2, 0]);
		assert.equal((await studio.importLibrary!({}, ctx)).added, 0);
	});
	const found = (await (await s.api(s.owner, "GET", "/assets?q=lantern")).json()) as { total: number };
	assert.equal(found.total, 1);
	await rm(old, { recursive: true, force: true });
});

it("leaves no engine behind when the server ends, and starts none for a Pi that never used it", async () => {
	s = await studioServer();
	assert.equal(await s.engine(), undefined, "no library yet");
	await s.api(s.owner, "GET", "/stats");
	const pid = await s.engine();
	assert.ok(pid !== undefined);
	const { dataDir } = s.t;
	await s.close();
	assert.equal(await engineOf(dataDir), undefined);
	assert.throws(() => process.kill(pid, 0));
});
