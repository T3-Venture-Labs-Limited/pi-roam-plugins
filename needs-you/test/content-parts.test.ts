// The parts of Content that need no server: how long a post is, what a design may be, his files, the searches, and what
// Typefully may be asked.

import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { addRule, dropRule, inOneLine, logDecision, logIdea, logOutcome, slugOf } from "../content/logs.ts";
import { look } from "../content/look.ts";
import type { Idea } from "../content/own.ts";
import { checkDesign, DesignError, draw } from "../content/picture.ts";
import { lengthOnX, unfit } from "../content/posts.ts";
import { mayOpen } from "../content/server.ts";
import { type Placed, type Post, rowsOf } from "../content/social.ts";
import { changePicture, postsOf, saveDraft, titlesOf, upload, wordsOf } from "../content/typefully.ts";
import { FAKES } from "../env.ts";
import { type ComposioAction, callComposio } from "../places/composio.ts";
import { OWNER } from "../profile.ts";
import { COMPANY, makeHome, PERSONAL } from "./fakes/home.ts";
import { changeState, type FakeState, readState, startingState, writeState } from "./fakes/state.ts";
import { startUploads, type Uploads } from "./fakes/uploads.ts";

const signal = AbortSignal.timeout(120_000);
const NOW = Date.parse("2026-12-23T09:00:00+01:00");

let folder: string;
let state: string;
let uploads: Uploads;
const before = { ...process.env };
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "content-test-"));
	state = join(folder, "state.json");
	writeState(state, startingState(NOW));
	uploads = await startUploads();
	changeState(state, (now) => {
		now.typefully.uploads = uploads.url;
	});
	makeHome(folder);
	const fake = (name: string) => fileURLToPath(new URL(`./fakes/${name}`, import.meta.url));
	process.env[FAKES.home] = folder;
	process.env[FAKES.composio] = fake("composio.mjs");
	process.env[FAKES.parallel] = fake("look.mjs");
	process.env[FAKES.treg] = fake("look.mjs");
	process.env.NEEDS_YOU_FAKE_STATE = state;
});
afterEach(async () => {
	const { refused } = readState(state);
	for (const name of [FAKES.home, FAKES.composio, FAKES.parallel, FAKES.treg, "NEEDS_YOU_FAKE_STATE"])
		if (before[name] === undefined) delete process.env[name];
		else process.env[name] = before[name];
	await uploads.close();
	await rm(folder, { recursive: true, force: true });
	assert.deepEqual(refused, [], "nothing was asked that isn't allowed");
});

const read = (path: string) => readFile(join(folder, path), "utf8");
const change = (fn: (now: FakeState) => void) => changeState(state, fn);

it("counts as X does: links, emoji, other alphabets, and what only looks like a link", () => {
	const cases: [string, number][] = [
		["", 0],
		["hello", 5],
		["a\nb", 3],
		["see https://example.com/a/very/long/address?with=things now", 4 + 23 + 4],
		["example.com is out", 23 + 7],
		["😀", 2],
		["👨‍👩‍👧‍👦 family", 2 + 7],
		["🇳🇱🇹🇭", 4],
		["日本", 4],
		["é", 1],
		["“quotes” – fine…", 17],
		["v1.2.3 and 3.5x", 15],
		["mail me@x.com", 13],
		["a".repeat(280), 280],
	];
	for (const [text, length] of cases) assert.equal(lengthOnX(text), length, text);
});

it("says what makes posts unfit for a draft", () => {
	assert.equal(unfit({ x: ["fine"], linkedin: "fine" }), undefined);
	assert.equal(unfit({ x: [], linkedin: "fine" }), undefined);
	assert.equal(unfit({ x: ["fine"], linkedin: "" }), undefined);
	assert.deepEqual(unfit({ x: [" "], linkedin: " \n" }), { kind: "nothing" });
	assert.deepEqual(unfit({ x: ["one", " "], linkedin: "" }), { kind: "empty", at: 2 });
	assert.deepEqual(unfit({ x: ["ok", "a".repeat(283)], linkedin: "" }), { kind: "x-long", at: 2, by: 3 });
	assert.deepEqual(unfit({ x: [], linkedin: "a".repeat(3_001) }), { kind: "linkedin-long", by: 1 });
	assert.deepEqual(unfit({ x: Array(8).fill("a"), linkedin: "" }), { kind: "long-thread" });
});

it("refuses a design that names anything to load or run", () => {
	const bad = [
		"<script>1</script>",
		"<ScRiPt src=x>",
		"< script>",
		'<img src="https://evil.example/x.png">',
		"<img src=file:///etc/passwd>",
		"<img src = '/x.png'>",
		'<iframe src="{{logo-black}}">',
		"<p onclick=alert(1)>",
		'<svg onload = "x()">',
		'<meta http-equiv="refresh" content="0;url=file:///etc/passwd">',
		"<link rel=stylesheet>",
		'<a href="javascript:x">',
		'<image xlink:href="http://x">',
		"<base>",
		"<form>",
	];
	for (const html of bad) assert.throws(() => checkDesign(html, ""), DesignError, html);
	for (const css of ["@import 'x'", "a{background:url(https://x)}", "a{background:url( 'x' )}", "</style><b>"])
		assert.throws(() => checkDesign("<p>", css), DesignError, css);
	assert.throws(() => checkDesign("a".repeat(60_001), ""), DesignError);
	checkDesign(
		'<img class="logo" src="{{logo-black}}"><svg><rect fill="url(#g)"/><use href="#a"/></svg><p>Conversion = 5</p>',
		"a{fill:url(#g)}",
	);
});

it("draws a design with the kit and the logo, and nothing of what it can't load", async () => {
	const png = await draw(
		{
			html: '<section class="canvas"><h1>Hello</h1><img class="logo" src="{{logo-black}}"></section>',
			css: ".canvas{width:1600px;height:900px;background:var(--accent)}",
			size: "wide",
		},
		signal,
	);
	const view = new DataView(png.buffer, png.byteOffset);
	assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from("PNG")]);
	assert.deepEqual([view.getUint32(16), view.getUint32(20)], [2_000, 1_125]);
	const tall = await draw({ html: "<p>x</p>", css: "", size: "tall" }, signal);
	const seen = new DataView(tall.buffer, tall.byteOffset);
	assert.deepEqual([seen.getUint32(16), seen.getUint32(20)], [1_350, 1_688]);
	assert.ok(tall.length < png.length + 100_000);
});

it("writes in the logs in the form each has, and changes nothing else", async () => {
	const idea = {
		day: "2026-12-23",
		number: 2,
		topic: "Hooks | that · work\nwell",
		pillar: "Guide",
		source: "https://a.example",
		on: "X + LinkedIn",
	};
	const old = await read(join(PERSONAL, "Post log.md"));
	await logIdea("personal", idea);
	const posts = await read(join(PERSONAL, "Post log.md"));
	const line = "- 2026-12-23 · Hooks / that, work well · Guide · proposed · — · https://a.example\n";
	assert.equal(posts, old.replace("- 2026-12-21", `${line}- 2026-12-21`));
	await logOutcome("personal", idea, "approved", "https://typefully.com/?d=1");
	assert.match(
		await read(join(PERSONAL, "Post log.md")),
		/Guide · approved · https:\/\/typefully\.com\/\?d=1 · https/,
	);
	assert.match(await read(join(PERSONAL, "Post log.md")), /Known topic · news · proposed · — ·/);

	await logIdea("company", idea);
	await logOutcome("company", idea, "rejected", "");
	const table = await read(join(COMPANY, "Post log.md"));
	assert.match(
		table,
		/\| 2026-12-22 \| 1 \| Data \| Known topic \| proposed \| \|\n\| 2026-12-23 \| 2 \| Guide \| Hooks \/ that, work well \| rejected \| \|\n$/,
	);

	await logDecision("personal", idea, "2026-12-24", "rejected", 'too "basic"\nreally');
	assert.match(
		await read(join(PERSONAL, "Feedback log.md")),
		/---\n\n- 2026-12-24 · Hooks \/ that, work well · X \+ LinkedIn · rejected · "too "basic" really"\n- 2026-12-16/,
	);
	await logDecision("company", idea, "2026-12-24", "edited", "");
	assert.match(
		await read(join(COMPANY, "Feedback log.md")),
		/\n- 2026-12-24 · #2 Hooks .* · APPROVED WITH EDITS · \(no comment\)\n- 2026-12-08/,
	);

	assert.equal(await addRule("personal", "2026-12-24", "Say the price\nfirst."), true);
	assert.match(
		await read(join(PERSONAL, "Playbook.md")),
		/\(newest first\)\n\n- 2026-12-24: Say the price first\.\n- 2026-12-08: .*\n\n## 8\. Last/,
	);
});

it("leaves a file that is gone alone, and a Playbook without a place for rules", async () => {
	await rm(join(folder, PERSONAL, "Post log.md"));
	await logIdea("personal", { day: "2026-12-23", number: 1, topic: "T", pillar: "P", source: "", on: "X" });
	await assert.rejects(read(join(PERSONAL, "Post log.md")));
	await writeFile(join(folder, PERSONAL, "Playbook.md"), "# Empty\n");
	assert.equal(await addRule("personal", "2026-12-23", "A rule that fits nowhere"), false);
	assert.equal(await read(join(PERSONAL, "Playbook.md")), "# Empty\n");
});

it("keeps every line when many are written at once", async () => {
	await Promise.all(
		Array.from({ length: 12 }, (_, at) =>
			logIdea("personal", { day: "2026-12-23", number: at, topic: `Topic ${at}`, pillar: "P", source: "", on: "X" }),
		),
	);
	assert.equal((await read(join(PERSONAL, "Post log.md"))).match(/^- 2026-12-23/gm)?.length, 12);
});

it("makes names for files, whatever the topic is", () => {
	assert.equal(slugOf("Meta: 28-day window — éé!"), "meta-28-day-window-ee");
	assert.equal(slugOf("../../etc/passwd"), "etc-passwd");
	assert.equal(slugOf("日本"), "picture");
	assert.ok(slugOf("a ".repeat(200)).length <= 48);
	assert.equal(inOneLine(" a |b\n\tc "), "a / b c");
});

it("looks with the words as data, and only at pages on the web", async () => {
	const ask = (where: "web" | "page" | "x" | "radar", query: string, days = 2) =>
		look({ where, query, days, now: NOW }, signal);
	assert.match(
		await ask("web", "--help; rm -rf /"),
		/## Report\nhttps:\/\/news\.example\/1 \(2026-12-21\)\nOn --help; rm -rf \//,
	);
	assert.match(await ask("page", "https://news.example/1"), /# The page/);
	assert.match(
		await ask("x", "coffee min_faves:200"),
		/@anna.*900 views, 5 likes.*\nhttps:\/\/x\.com\/anna\/status\/1\ncoffee min_faves:200 since:2026-12-21/s,
	);
	assert.equal(await ask("radar", ""), "Lead: a report (https://example.com/a)");
	change((now) => {
		now.radar = [{ text: "Old" }, { text: "Good <@U1>", reactions: [{ name: "writing_hand" }] }];
	});
	assert.equal(await ask("radar", ""), `Old\n\n[${OWNER} marked this one] Good`);
	for (const address of [
		"file:///etc/passwd",
		"ftp://x.example",
		"not an address",
		"https://me:pw@x.example",
		"--help",
	])
		await assert.rejects(ask("page", address), address);
	const { calls } = readState(state);
	assert.equal(calls.filter(({ what }) => what.startsWith("extract")).length, 1);
});

it("reads posts of X in the forms of each service treg asks", async () => {
	const answer = (post: object) => {
		change((now) => {
			now.posts = [post];
		});
		return look({ where: "x", query: "coffee", days: 2, now: NOW }, signal);
	};
	const other = {
		author: "bob",
		author_name: "Bob",
		created: "2026-12-22",
		id: "7",
		likes: "12",
		replies: "3",
		views: "100",
		text: "Hi",
		url: "https://x.com/bob/status/7",
	};
	assert.equal(
		await answer(other),
		"@bob, 2026-12-22: 100 views, 12 likes, 3 replies\nhttps://x.com/bob/status/7\nHi",
	);
	assert.match(
		await answer({ tweet_id: "8", user_info: { screen_name: "cy" }, text: "Yo", favorites: 1 }),
		/@cy, : 1 likes\nhttps:\/\/x\.com\/cy\/status\/8\nYo/,
	);
	assert.match(await answer({ tweet_id: "9", text: "No name" }), /https:\/\/x\.com\/i\/status\/9/);
});

const posts = { x: ["one", "two"], linkedin: "long" };
const draft = { title: "COMPANY DAILY 2026-12-23 · Data · T", posts, notes: "Notes", media: "" };

it("asks Typefully only for its two sets, and never with a time", async () => {
	const ask = (args: object) => callComposio("TYPEFULLY_CREATE_DRAFT", "typefully_account", args as never, signal);
	for (const args of [
		{ platforms: {} },
		{ social_set_id: 268871, platforms: {} },
		{ social_set_id: "100002", platforms: {} },
		{ social_set_id: 100002, platforms: {}, publish_at: "now" },
		{ social_set_id: 100002, platforms: {}, publish_at: null },
		{ social_set_id: 100002, platforms: {}, share: true },
	])
		await assert.rejects(ask(args), /not something this plugin may do/);
	await assert.rejects(
		callComposio("TYPEFULLY_DELETE_DRAFT" as never, "typefully_account", { social_set_id: 100002 }, signal),
	);
	assert.equal(readState(state).calls.length, 0, "refused before a program starts");
});

it("makes one draft with its picture in the right set, also when the answer gets lost", async () => {
	const media = await upload("company", "a-card", Buffer.from("PNG bytes"), signal);
	assert.equal(uploads.got.get(media)?.toString(), "PNG bytes");
	change((now) => {
		now.switches.typefullyLost = true;
	});
	await assert.rejects(saveDraft("company", { ...draft, media }, false, signal));
	const made = await saveDraft("company", { ...draft, media }, true, signal);
	const { drafts } = readState(state).typefully;
	assert.equal(drafts.length, 1);
	assert.equal(made.id, drafts[0]!.id);
	assert.equal(made.link, `https://typefully.com/?d=${made.id}&a=100002`);
	assert.equal(drafts[0]!.set, 100002);
	assert.deepEqual(drafts[0]!.platforms, {
		x: { enabled: true, posts: [{ text: "one", media_ids: [media] }, { text: "two" }] },
		linkedin: { enabled: true, posts: [{ text: "long", media_ids: [media] }] },
	});
	assert.deepEqual(await titlesOf("company", signal), [draft.title]);
	assert.deepEqual(await titlesOf("personal", signal), []);
});

it("leaves out a platform an idea isn't for", async () => {
	await saveDraft("personal", { ...draft, posts: { x: [], linkedin: "long" } }, false, signal);
	assert.deepEqual(Object.keys(readState(state).typefully.drafts[0]!.platforms), ["linkedin"]);
});

it("changes a picture with the texts as they are there, and never in a scheduled draft", async () => {
	const { id } = await saveDraft("company", draft, false, signal);
	change((now) => {
		now.typefully.drafts[0]!.platforms.x!.posts![0]!.text = "one, as he changed it";
	});
	assert.equal(await changePicture("company", id, { from: "m1", to: "m2" }, signal), "changed");
	const [now_] = readState(state).typefully.drafts;
	assert.deepEqual(now_!.platforms.x!.posts, [{ text: "one, as he changed it", media_ids: ["m2"] }, { text: "two" }]);
	for (const status of ["scheduled", "published"] as const) {
		change((now) => {
			now.typefully.drafts[0]!.status = status;
		});
		assert.equal(await changePicture("company", id, { from: "m2", to: "m3" }, signal), "scheduled");
	}
	assert.doesNotMatch(JSON.stringify(readState(state).typefully.drafts), /m3/);
});

it("keeps the other pictures he put in a draft, wherever they are", async () => {
	const { id } = await saveDraft("company", { ...draft, media: "m1" }, false, signal);
	change((now) => {
		const { x, linkedin } = now.typefully.drafts[0]!.platforms;
		x!.posts![0]!.media_ids = ["his", "m1"];
		x!.posts![1]!.media_ids = ["later"];
		linkedin!.posts![0]!.media_ids = [];
	});
	assert.equal(await changePicture("company", id, { from: "m1", to: "m2" }, signal), "changed");
	const { x, linkedin } = readState(state).typefully.drafts[0]!.platforms;
	assert.deepEqual(
		x!.posts!.map(({ media_ids }) => media_ids),
		[["his", "m2"], ["later"]],
	);
	assert.deepEqual(linkedin!.posts![0]!.media_ids, ["m2"]);
});

it("notes an outcome in the idea's own line, not in one with a topic like it", async () => {
	const idea = (topic: string, number: number) => ({
		day: "2026-12-23",
		number,
		topic,
		pillar: "P",
		source: "",
		on: "X",
	});
	for (const side of ["personal", "company"] as const) {
		await logIdea(side, idea("Coffee prices today", 1));
		await logIdea(side, idea("Coffee prices", 2));
		assert.equal(await logOutcome(side, idea("Coffee prices", 2), "rejected", ""), true);
		const log = await read(join(side === "personal" ? PERSONAL : COMPANY, "Post log.md"));
		assert.match(log, /Coffee prices today.*proposed/);
		assert.match(log, /Coffee prices (·|\|).*rejected/);
	}
});

it("loses nothing someone else saves at the same moment, and says when a file is away", async () => {
	const path = join(folder, COMPANY, "Playbook.md");
	const before = await read(join(COMPANY, "Playbook.md"));
	await Promise.all([
		addRule("company", "2026-12-23", "A rule from the agent"),
		writeFile(path, `${before}\nBy a colleague\n`),
	]);
	const after = await read(join(COMPANY, "Playbook.md"));
	assert.match(after, /By a colleague/);
	await rm(path);
	assert.equal(await addRule("company", "2026-12-23", "Nowhere to go"), false);
	assert.equal(
		await logDecision(
			"personal",
			{ day: "d", number: 1, topic: "t", pillar: "p", source: "", on: "X" },
			"2026-12-23",
			"approved",
			"",
		),
		true,
	);
	assert.deepEqual(
		(await readdir(join(folder, PERSONAL))).sort(),
		["Feedback log.md", "Playbook.md", "Post log.md"],
		"no file left aside",
	);
});

it("takes a rule out again, that one alone", async () => {
	await addRule("personal", "2026-12-23", "Say the price first.");
	assert.equal(await dropRule("personal", "Say the price"), false);
	assert.equal(await dropRule("personal", "Say the price first."), true);
	assert.doesNotMatch(await read(join(PERSONAL, "Playbook.md")), /price first/);
	assert.match(await read(join(PERSONAL, "Playbook.md")), /A worked example/);
});

const line = (id: string, more: Partial<Idea> = {}, draft = 0, at = 1): Placed => ({
	mark: id,
	at,
	draft,
	idea: {
		id,
		day: "2026-12-22",
		topic: `Topic ${id}`,
		pillar: "News",
		why: "",
		sources: [],
		visual: "",
		check: "",
		x: ["x"],
		linkedin: "",
		comment: "",
		state: "proposed",
		step: "none",
		reason: "",
		edited: false,
		picture: "",
		alt: "",
		link: "",
		problem: "",
		undo: false,
		...more,
	},
});
const social = (id: number, more: Partial<Post> = {}): Post => ({
	id,
	title: `Post ${id}`,
	status: "draft",
	at: 0 as EpochMs,
	edited: id as EpochMs,
	link: "https://typefully.com",
	x: true,
	linkedin: true,
	...more,
});
const sorted = (ideas: readonly Placed[], posts: readonly Post[], at = 1) => {
	const rows = rowsOf(ideas, { side: "company", at: at as EpochMs, problem: "", posts: [...posts] });
	const of = (tab: string) => rows.filter((row) => row.tab === tab).map(({ id }) => id);
	return { review: of("review"), drafts: of("drafts"), scheduled: of("scheduled"), rejected: of("rejected"), rows };
};

it("sorts ideas and Typefully's posts into the tabs, each in its order, nothing twice", () => {
	const approved = (step: Idea["step"]) => ({ state: "approved", step }) as const;
	const { review, drafts, scheduled, rejected, rows } = sorted(
		[
			line("new1", {}, 0, 1),
			line("new2", {}, 0, 2),
			line("old", { day: "2026-12-21" }),
			line("stuck", { ...approved("stuck"), day: "2026-12-20" }),
			line("drawing", approved("drawing")),
			line("there", approved("saved"), 5),
			line("planned", approved("saved"), 6),
			line("no", { state: "rejected" }),
			line("late", { state: "expired", day: "2026-12-19" }),
		],
		[
			social(6, { status: "scheduled", at: 200 as EpochMs }),
			social(7, { status: "scheduled", at: 100 as EpochMs, title: "COMPANY DAILY 2026-12-01 · Data · Older one" }),
			social(8, { status: "error", at: 300 as EpochMs }),
			social(5),
			social(9),
		],
	);
	assert.deepEqual(review, ["stuck", "new1", "new2", "old"]);
	assert.deepEqual(drafts, ["drawing", "t9", "there"]);
	assert.deepEqual(scheduled, ["t8", "t7", "planned"]);
	assert.deepEqual(rejected, ["no", "late"]);
	const older = rows.find(({ id }) => id === "t7")!;
	assert.deepEqual([older.topic, older.pillar], ["Older one", "Data"]);
});

it("leaves out an idea whose post is out, but only once Typefully was looked at", () => {
	const idea = line("gone", { state: "approved", step: "saved" }, 5);
	assert.deepEqual(sorted([idea], []).rows, []);
	assert.deepEqual(sorted([idea], [], 0).drafts, ["gone"]);
});

it("reads every draft and what is planned, page by page, and changes nothing", async () => {
	change((now) => {
		const platforms = { x: { enabled: true, posts: [{ text: "one" }, { text: "two", media_ids: ["m", "n"] }] } };
		for (let id = 1; id <= 60; id++)
			now.typefully.drafts.push({ id, set: 100002, title: `D ${id}`, notes: "", platforms, status: "draft" });
		now.typefully.drafts.push(
			{ id: 61, set: 100002, title: "", notes: "", platforms, status: "scheduled", time: "2027-01-13T14:00:00Z" },
			{ id: 62, set: 100002, title: "Out", notes: "", platforms, status: "published" },
			{ id: 63, set: 100001, title: "His", notes: "", platforms, status: "draft" },
		);
	});
	const before = JSON.stringify(readState(state).typefully.drafts);
	const posts = await postsOf("company", signal);
	assert.equal(posts.length, 61);
	assert.deepEqual([posts[0]?.id, posts[0]?.at, posts[0]?.linkedin], [61, Date.parse("2027-01-13T14:00:00Z"), false]);
	assert.deepEqual(await wordsOf("company", 61, signal), { x: ["one", "two"], linkedin: "", pictures: 2 });
	assert.equal(JSON.stringify(readState(state).typefully.drafts), before);
	const call = (action: ComposioAction, more: object) =>
		callComposio(action, "typefully_account", { social_set_id: 100002, draft_id: 1, ...more }, signal);
	for (const more of [{ status: "scheduled" }, { publish_at: "now" }, { offset: 1 }])
		await assert.rejects(call("TYPEFULLY_UPDATE_DRAFT", more), /may do/);
	await assert.rejects(call("TYPEFULLY_LIST_DRAFTS", { publish_at: "now" }), /may do/);
});

it("opens only addresses the agent was shown", () => {
	const seen = new Set(["https://news.example/a?id=1", "https://news.example/b"]);
	for (const good of [
		"https://news.example/a?id=1",
		"https://news.example/b/",
		"https://news.example/b#part",
		" https://news.example/b. ",
		"https://example.com/blog/hooks",
	])
		assert.equal(mayOpen(good, seen), true, good);
	for (const bad of [
		"https://evil.example/?d=secret",
		"https://news.example/a?id=1&d=secret",
		"https://news.example/",
		"https://example.com.evil.example/",
		"https://example.com/?d=secret",
		"https://evil.example/https://news.example/b",
	])
		assert.equal(mayOpen(bad, seen), false, bad);
});

it("says when Typefully can't use a picture", async () => {
	change((now) => {
		now.switches.mediaFails = true;
	});
	await assert.rejects(upload("company", "a", Buffer.from("x"), signal), /couldn't use the picture/);
});
