// The agents' tools through a session's real worker and scripts: a picture made, saved into the session's folder and
// seen; an edit of the newest picture; a file of the folder as the source; a slow job that ends later and says so in the
// session; pictures of another tool collected; a guest's word that spends nothing; the thing disabled, no tools.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	until,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, person, type TestHarness, testHarness, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { MEDIA_PATH } from "../own.ts";
import { png, speech } from "./fake-provider.ts";
import { painter } from "./painter.ts";
import { signIn, signInServices } from "./sign-in.ts";
import { eventually, ROOT, type Studio, studioServer } from "./studio-server.ts";

let s: Studio;
let h: TestHarness | undefined;
let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "studio-session-"));
	const drawing = await painter();
	s = await studioServer({ plugins: [drawing] });
	const machine = await s.t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	h = await testHarness(
		s.t,
		{ plugins: [ROOT, drawing, ENVIRONMENTS], location: { machine: machine as never, folder: ids.folder(folder) } },
		context,
	);
	await h.held(s.studio, (held) => held.granted.has("tools"), context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await s?.close();
		await rm(folder, { recursive: true, force: true });
	}
});
const ENVIRONMENTS = new URL("../../node_modules/@earendil-works/pi-roam/plugins/environments/", import.meta.url)
	.pathname;

/** What script `code` returned, run by the agent after `said`. */
async function script(code: string, said = "Go."): Promise<{ readonly text: string; readonly value: any }> {
	h!.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h!.ask(said, context)).status, "done");
	const { text } = h!.results().at(-1)!;
	const at = text.indexOf("{");
	return { text, value: at < 0 ? undefined : JSON.parse(text.slice(at, text.lastIndexOf("}") + 1)) };
}
/** A make's answer without its previews' bytes. */
const make = (args: object) => `
	const made = await tools.superdao__studio__studio__make(${JSON.stringify(args)});
	return { ...made, images: made.images.map(({ data, ...rest }) => ({ ...rest, bytes: data.length })) };`;

it("makes a picture, says its cost, saves it into the folder, and edits the newest one", async () => {
	const { value } = await script(make({ op: "generate", prompt: "a red kite" }));
	assert.equal(value.state, "succeeded");
	assert.match(value.text, /Job job_\w+ started on Fake: paint-1/);
	assert.match(value.text, /cost|est/);
	assert.equal(value.files.length, 1);
	assert.match(value.files[0], /\/studio\/image-[0-9a-f]{8}\.png$/);
	assert.ok(value.files[0].startsWith(folder));
	assert.deepEqual(await readdir(join(folder, "studio")), [value.files[0].split("/").at(-1)]);
	assert.equal(value.images[0].mimeType, "image/webp");
	assert.ok(value.images[0].bytes > 100);

	const edited = await script(make({ op: "edit", prompt: "make it blue" }));
	const shown = (await (await s.api(s.owner, "GET", `/assets/${edited.value.assets[0].id}`)).json()) as any;
	assert.deepEqual(
		shown.parents.map((edge: any) => [edge.role, edge.parentId]),
		[["source", value.assets[0].id]],
	);
	assert.equal(shown.asset.sessionId, h!.session);
	assert.equal(shown.asset.workspacePath, edited.value.files[0]);
	assert.match(shown.asset.workspaceRoot, /^pi:[0-9a-f-]{36}$/, "filed under the place the session is in");

	const found = await script(`return await tools.superdao__studio__studio__gallery({ query: "kite" });`);
	assert.match(found.value.text, /1 match/);
	const models = await script(`return await tools.superdao__studio__studio__models({});`);
	assert.match(models.value.text, /openai-compat:fake\/paint-1/);
	assert.ok(!/studio_make/.test(models.value.text));
});

it("files what a person makes under a session they see, and under no other", async () => {
	const { value } = await script(make({ op: "generate", prompt: "a red kite" }));
	const of = async (id: string) => ((await (await s.api(s.owner, "GET", `/assets/${id}`)).json()) as any).asset;
	const place = (await of(value.assets[0].id)).workspaceRoot;
	const body = JSON.stringify({
		op: "generate",
		modelId: "openai-compat:fake/paint-1",
		prompt: "a boat",
		inputs: {},
		params: {},
		sessionId: h!.session,
	});
	const bob = await person(s.t, { name: "Bob" }, context);
	const client = await s.t.client(s.owner, context);
	await client.root(async (ctx) => {
		const pi = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
		await pi.setRole({ thing: s.studio, party: { kind: "person", person: bob.person }, role: "editor" }, ctx);
	}, context);
	await s.as(s.owner, async (studio, ctx) => {
		const said = await studio.request!({ method: "POST", path: "/jobs", body }, ctx);
		assert.equal(said.status, 202, said.body);
		const { job } = JSON.parse(said.body);
		assert.deepEqual([job.sessionId, job.workspaceRoot], [h!.session, place]);
	});
	// Bob makes media too, but the session isn't his to see: he can't file under it, by the page's link or the route.
	await s.as(bob, async (studio, ctx) => {
		const said = await studio.request!({ method: "POST", path: "/jobs", body }, ctx);
		assert.deepEqual([said.status, JSON.parse(said.body).error], [400, "unknown-session"]);
		await assert.rejects(studio.request!({ method: "GET", path: "/x/../../../../internal/import" }, ctx));
	});
	const forged = { "x-studio-session": h!.session, "x-studio-place": place };
	assert.equal((await s.api(bob, "POST", "/jobs", JSON.parse(body), forged)).status, 400);
});

// The addresses' own sign-in is the sign-in plugin's, which a test's person has none of: the browser is where they are used.
it("hands a page one address of the media, and serves any asset there to who may see it", async () => {
	const { value } = await script(make({ op: "generate", prompt: "a red kite" }));
	const asset = value.assets[0].id;
	const { url, again } = await s.as(s.owner, async (studio, ctx) => ({
		url: (await studio.media!({ again: false }, ctx)).url,
		again: (await studio.media!({ again: false }, ctx)).url,
	}));
	assert.equal(again, url, "one address, so a browser keeps what it loaded");
	const at = (as: string, who = s.owner, id = asset) =>
		fetch(new URL(`${MEDIA_PATH}?asset=${id}&as=${as}&w=320`, `http://127.0.0.1:${s.t.port}`), {
			headers: { authorization: `Bearer ${s.t.token(who)}` },
		});
	assert.equal((await at("thumb")).headers.get("content-type"), "image/webp");
	assert.equal((await at("file")).headers.get("content-type"), "image/png");
	assert.equal((await at("settings")).status, 400);
	assert.equal((await at("file", s.owner, "../jobs")).status, 400);
	assert.equal((await at("file", await person(s.t, { name: "Bob" }, context))).status, 403);
});

it("takes a file of the session's folder as the source, and refuses one that is no picture", async () => {
	await writeFile(join(folder, "pier.png"), png(32, 24, [10, 90, 160]));
	await writeFile(join(folder, "notes.txt"), "no picture");
	const { value } = await script(make({ op: "edit", source_path: "pier.png", prompt: "at night" }));
	assert.equal(value.state, "succeeded");
	const sent = s.fake.asked.find(({ path }) => path.endsWith("/images/edits"))!;
	assert.ok(Number(sent.body) > 100, "the picture went to the provider");
	const refused = await script(make({ op: "edit", source_path: "notes.txt", prompt: "x" }));
	assert.match(refused.text, /[Uu]nsupported or unrecognised/);
});

it("answers a slow job at once, and its files once it ended", async () => {
	const { promise, resolve: go } = Promise.withResolvers<void>();
	s.fake.hold(promise);
	const { value } = await script(make({ op: "generate", prompt: "slow", run_in_background: true }));
	assert.match(value.text, /You will get a message in this session/);
	assert.deepEqual(value.files, []);
	go();
	const told = await eventually(
		async () => ((await (await s.api(s.owner, "GET", `/jobs/${value.job}`)).json()) as any).job.state,
		(state) => state === "succeeded",
	);
	assert.equal(told, "succeeded");
	const later = await script(`
		const got = await tools.superdao__studio__studio__job({ id: ${JSON.stringify(value.job)} });
		return { files: got.files, state: got.state };`);
	assert.equal(later.value.files.length, 1);
	assert.ok((await readFile(later.value.files[0])).length > 100);
});

it("takes a file wherever a picture is asked for, and one of Studio's styles", async () => {
	await writeFile(join(folder, "pier.png"), png(32, 24, [10, 90, 160]));
	await writeFile(join(folder, "boat.png"), png(16, 16, [200, 20, 20]));
	const { value } = await script(
		make({ op: "edit", source: "pier.png", references: ["./boat.png"], prompt: "a pier", style: "street-35mm" }),
	);
	assert.equal(value.state, "succeeded");
	const { asset, parents } = (await (await s.api(s.owner, "GET", `/assets/${value.assets[0].id}`)).json()) as any;
	assert.deepEqual(parents.map(({ role }: any) => role).sort(), ["reference", "source"]);
	assert.match(asset.prompt, /^a pier, shot on 35mm/);
	const unknown = await script(make({ op: "generate", prompt: "x", style: "nonsense" }));
	assert.match(unknown.text, /Unknown style .*portrait-natural/);
	const listed = await script(`return { ...(await tools.superdao__studio__studio__models({ styles: true })) };`);
	assert.match(listed.value.text, /street-35mm — 35mm street film/);
});

/** What the gallery's tool or `organise` answers, without its previews' bytes. */
const gallery = (name: "gallery" | "organise", args: object) => `
	const said = await tools.superdao__studio__studio__${name}(${JSON.stringify(args)});
	return { ...said, images: said.images.length };`;

it("keeps the gallery in order: brings a file in, marks, groups, finds, saves, deletes and restores", async () => {
	await writeFile(join(folder, "pier.png"), png(32, 24, [10, 90, 160]));
	const added = await script(
		gallery("organise", {
			add: ["pier.png"],
			title: "The pier",
			favourite: true,
			rating: 4,
			add_tags: ["Sea", "blue"],
			collection: "Holiday",
		}),
	);
	const [{ id }] = added.value.assets;
	const read = async () => ((await (await s.api(s.owner, "GET", `/assets/${id}`)).json()) as any).asset;
	const { title, favorite, rating, tags, source } = await read();
	assert.deepEqual([title, favorite, rating, tags, source], ["The pier", true, 4, ["blue", "sea"], "import"]);

	const found = await script(gallery("gallery", { collection: "holiday", save: true }));
	assert.deepEqual([found.value.assets.length, found.value.files.length, found.value.images], [1, 1, 1]);
	assert.deepEqual(await readFile(found.value.files[0]), await readFile(join(folder, "pier.png")));
	const looked = await script(gallery("gallery", { asset: id }));
	assert.deepEqual([looked.value.files, looked.value.images], [[], 1]);
	assert.match((await script(gallery("gallery", { collection: "Work" }))).text, /no collection .*Holiday \(1\)/);

	await script(gallery("organise", { assets: [id], delete: true }));
	assert.equal((await script(gallery("gallery", { query: "pier" }))).value.assets.length, 0);
	assert.match((await script(gallery("organise", { assets: [id], title: "x" }))).text, /is deleted; restore it first/);
	assert.deepEqual((await script(gallery("gallery", { deleted: true }))).value.assets, [{ id, kind: "image" }]);
	await script(gallery("organise", { assets: [id], restore: true, remove_tags: ["blue"] }));
	const back = await read();
	assert.deepEqual([back.title, back.favorite, back.tags], ["The pier", true, ["sea"]]);
	assert.equal((await script(gallery("gallery", { query: "pier" }))).value.assets.length, 1);

	// Nothing changes when one of them is unknown.
	const half = await script(gallery("organise", { assets: [id, "01MAFED0CQZVNE243PBYCXPG73"], delete: true }));
	assert.match(half.text, /Unknown asset/);
	assert.equal((await read()).deletedAt, undefined);

	await script(make({ op: "generate", prompt: "a red kite" }));
	assert.match((await script(gallery("gallery", { spend_days: 7 }))).value.text, /^Last 7 day\(s\): \$/);
});

it("works for the person who asked: a guest without a role on Studio makes nothing", async () => {
	const guest = await person(s.t, { name: "Guest" }, context);
	const open = await h!.harness(context);
	const mine = (await script(make({ op: "generate", prompt: "the owner's" }))).value.assets[0].id;
	const attempts = `const why = [];
		for (const [name, args] of [["make", { op: "generate", prompt: "free" }], ["gallery", {}], ["organise", { assets: [${JSON.stringify(mine)}], delete: true }]])
			await tools["superdao__studio__studio__" + name](args).then(() => why.push("done"), (error) => why.push(error.message));
		return { why };`;
	const asked = s.fake.asked.length;
	h!.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: attempts })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("No.")]),
	]);
	await open.submit(
		undefined,
		{ text: "Make me one", author: { kind: "person", person: guest.person, name: "Guest" }, requestId: uuidv7() },
		context,
	);
	const said = await eventually(
		async () => h!.results().at(-1)?.text ?? "",
		(text) => text.includes('"why"'),
	);
	assert.equal(said.match(/may not use Studio/g)?.length, 3, said);
	assert.equal(((await (await s.api(s.owner, "GET", `/assets/${mine}`)).json()) as any).asset.deletedAt, undefined);
	assert.equal(s.fake.asked.length, asked);
	// The owner's next word is the owner's.
	assert.equal((await script(make({ op: "generate", prompt: "mine" }))).value.state, "succeeded");
});

it("puts a picture another tool made into the gallery, with who asked for what", async () => {
	await script(
		`await tools.paint__draw({ prompt: "a heron" }); await tools.paint__draw({ prompt: "again" }); return {};`,
	);
	const { items, total } = await eventually(
		async () => (await (await s.api(s.owner, "GET", "/assets?source=agent")).json()) as any,
		(list) => list.total > 0,
	);
	assert.equal(total, 1, "one picture, however often it is made");
	assert.equal(items[0].prompt, "a heron");
	assert.equal(items[0].origin.tool, "paint__draw");
	assert.equal(items[0].sessionId, h!.session);
	// A picture only looked at is not collected, nor is one of Studio's own.
	assert.equal(((await (await s.api(s.owner, "GET", "/assets")).json()) as any).total, 1);
});

it("uses the owner's subscription before their key, and speaks a text into the session's folder", async () => {
	const services = signInServices();
	try {
		await signIn(s.t, s.owner, "grok");
		await s.as(s.owner, (studio, ctx) =>
			until(studio.signIns!, ({ grok }) => grok.state === "ready", within("the sign-in", ctx)),
		);
		const { value } = await script(make({ op: "generate", prompt: "a red kite" }));
		assert.match(value.text, /Grok Imagine 2\.0; included in the owner's subscription/);
		assert.ok(s.fake.asked.every(({ key }) => key === "grok-token-live" || key === ""));
		const clip = await script(make({ op: "generate", kind: "video", prompt: "a red kite in the wind" }));
		assert.match(clip.value.text, /Grok Video 1\.5; included .* It runs in the background/);
		const wrong = await script(
			make({ op: "generate", kind: "video", prompt: "x", model: "grok-sub:grok-imagine-image-2.0" }),
		);
		assert.match(wrong.text, /makes images, not video/);
		const spoken = await script(make({ op: "speak", prompt: "Good evening." }));
		assert.equal(spoken.value.state, "succeeded", spoken.value.text);
		assert.deepEqual(spoken.value.assets[0].kind, "audio");
		assert.match(spoken.value.files[0], /\/studio\/audio-[0-9a-f]{8}\.mp3$/);
		assert.deepEqual(await readFile(spoken.value.files[0]), await speech());
		assert.deepEqual(spoken.value.images, []);
	} finally {
		services.end();
	}
});
