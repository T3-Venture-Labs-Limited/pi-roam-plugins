// Content from the clock to Typefully, on a real server with real locked chats and a scripted agent: ideas once a day,
// his decisions together, pictures, one draft, what a stop or a failure leaves, and what no agent can do.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callsAnswer, ids, person, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../content/forms.ts";
import { IdeasStore } from "../content/ideas-store.ts";
import { type ContentSettings, type Idea, type IdeaRow, type NewIdea, OwnContent } from "../content/own.ts";
import { FAKES } from "../env.ts";
import type { Side } from "../sides.ts";
import { COMPANY, makeHome, PERSONAL } from "./fakes/home.ts";
import { changeState, type FakeState, readState, startingState, writeState } from "./fakes/state.ts";
import { startUploads, type Uploads } from "./fakes/uploads.ts";
import { as, asServer, conversation, eventually, inputs, type World, world } from "./world.ts";

const at = (time: string) => Date.parse(time);
const zone = "Europe/Paris";
/** A Wednesday, before 09:00. */
const EARLY = at("2026-12-23T08:00:00+01:00");
const MINUTE = 60_000;

let folder: string;
let state: string;
let uploads: Uploads;
let w: World;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "content-flow-"));
	state = join(folder, "state.json");
	writeState(state, startingState(EARLY));
	uploads = await startUploads();
	change((now) => {
		now.typefully.uploads = uploads.url;
		now.typefully.drafts.push({
			id: 9_999,
			set: 100002,
			title: "Planned already",
			notes: "",
			platforms: {},
			status: "scheduled",
		});
	});
	makeHome(folder);
	process.env.NEEDS_YOU_FAKE_STATE = state;
	const fake = (name: string) => fileURLToPath(new URL(`./fakes/${name}`, import.meta.url));
	w = await world(
		{},
		{
			[FAKES.composio]: fake("composio.mjs"),
			[FAKES.parallel]: fake("look.mjs"),
			[FAKES.treg]: fake("look.mjs"),
			[FAKES.home]: folder,
			[FAKES.look]: "150",
		},
		{ now: EARLY, zone },
	);
	// Each test switches on what it is about.
	for (const side of ["personal", "company"] as const) await choose(side, { on: false });
});
afterEach(async () => {
	const { refused } = readState(state);
	await w?.close();
	await uploads.close();
	delete process.env.NEEDS_YOU_FAKE_STATE;
	await rm(folder, { recursive: true, force: true });
	assert.deepEqual(refused, [], "nothing was asked that isn't allowed");
});

const change = (fn: (now: FakeState) => void) => changeState(state, fn);
const read = (path: string) => readFile(join(folder, path), "utf8");
const drafts = () => readState(state).typefully.drafts.filter(({ id }) => id !== 9_999);

const own = <T>(
	side: Side,
	fn: (own: Reference<typeof OwnContent>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> => as(w, w.owner, async (ctx) => fn(await ctx.get(OwnContent, { side }), ctx));
async function choose(side: Side, settings: Partial<ContentSettings>): Promise<void> {
	await own(side, async (mine, ctx) => {
		const now = await until(mine.settings, () => true, ctx);
		await mine.choose({ ...now, ...settings }, ctx);
		const there = (all: ContentSettings) =>
			Object.entries(settings).every(([key, value]) => isDeepStrictEqual(all[key as keyof ContentSettings], value));
		await until(mine.settings, there, within("the settings", ctx));
	});
}

type Call = Parameters<typeof callsAnswer>[0][number];

/** An agent that says `script` in the chats made from now on. */
async function agent(side: Side, script: readonly Parameters<typeof callsAnswer>[0][]): Promise<void> {
	const pi = await asServer(w, async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const answers = [
		...script.map((calls) => (calls.length === 0 ? "Status: done" : callsAnswer(calls))),
		"Status: done",
	];
	const provider = await testModelProvider(w.t, { workspace: pi, by: w.owner, script: answers }, context);
	await choose(side, { model: { provider, model: ids.model("faux-1"), thinking: "off" } });
}

const idea = (topic: string, more: Partial<NewIdea> = {}) => ({
	tool: TOOLS.idea,
	args: {
		topic,
		pillar: "Data",
		why: "It surprises",
		sources: [{ title: "The report", url: "https://news.example/1" }],
		visual: "A chart of two bars",
		check: "",
		x: [`${topic}: one`, "two"],
		linkedin: `${topic} for LinkedIn`,
		comment: "",
		...more,
	},
});
const card = (id: string, html = "<h1>Card</h1>") => ({
	tool: TOOLS.draw,
	args: { idea: id, size: "wide", html, css: "", alt: "Two bars" },
});

const rows = (side: Side, done: (all: readonly IdeaRow[]) => boolean) =>
	own(side, async (mine, ctx) =>
		until(mine.rows, done, within("the ideas", ctx)).catch((error: unknown) => {
			throw new Error(`never: ${JSON.stringify([mine.rows.value, mine.desk.value])}`, { cause: error });
		}),
	);
const whole = async (side: Side, topic: string, done: (idea: Idea) => boolean = () => true): Promise<Idea> => {
	let found: Idea | undefined;
	await eventually(
		async () => {
			found = await own(side, async (mine, ctx) => {
				const all = await until(mine.rows, () => true, ctx);
				const row = all.find((each) => each.topic === topic);
				return row === undefined ? undefined : ((await mine.read({ id: row.id }, ctx))?.idea ?? undefined);
			});
			return found !== undefined && done(found);
		},
		`${topic} came to it: ${JSON.stringify(found)}`,
	);
	return found!;
};
const approve = (side: Side, { id, x, linkedin }: Pick<Idea, "id" | "x" | "linkedin">) =>
	own(side, (mine, ctx) => mine.approve({ id, x, linkedin }, ctx));
const reject = (side: Side, { id }: Pick<Idea, "id">, reason: string) =>
	own(side, (mine, ctx) => mine.reject({ id, reason }, ctx));
const begin = (side: Side) => own(side, (mine, ctx) => mine.begin({}, ctx));
const free = (side: Side) =>
	own(side, (mine, ctx) => until(mine.desk, ({ working }) => working === "", within("the agent's end", ctx)));

const chats = (): Promise<SessionId[]> =>
	asServer(w, async (ctx) => (await (await ctx.get(IdeasStore, {})).chats({}, ctx)).map(({ session }) => session));
const given = async (index: number) => {
	const session = (await chats()).at(index)!;
	return (
		await conversation(w, session, async (_ref, waitFor) => inputs(await waitFor((view) => inputs(view).length > 0)))
	)[0]!;
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The three ideas of a day on `side`, by hand. */
async function three(side: Side): Promise<Idea[]> {
	await agent(side, [[idea("Alpha"), idea("Beta"), idea("Gamma")]]);
	await own(side, (mine, ctx) => mine.write({}, ctx));
	await rows(side, (all) => all.length === 3);
	await free(side);
	return Promise.all(["Alpha", "Beta", "Gamma"].map((topic) => whole(side, topic)));
}

it("writes ideas once a day at its time, on weekdays for Company, and makes up no missed day", async () => {
	const count = async () => (await chats()).length;
	await agent("company", [[idea("Alpha")]]);
	await choose("company", { on: true });
	await pause(600);
	assert.equal(await count(), 0, "not before 09:00");
	await w.clock({ now: at("2026-12-23T09:00:10+01:00"), zone });
	await rows("company", (all) => all.length === 1);
	await free("company");
	await w.clock({ now: at("2026-12-23T23:00:00+01:00"), zone });
	await pause(600);
	assert.equal(await count(), 1, "once that day");
	// The laptop was off from Thursday to Sunday: nothing on Sunday, and once on Monday.
	await w.clock({ now: at("2026-12-27T12:00:00+01:00"), zone });
	await pause(600);
	assert.equal(await count(), 1);
	await agent("company", [[idea("Later")]]);
	await w.clock({ now: at("2026-12-28T11:00:00+01:00"), zone });
	await rows("company", (all) => all.some(({ topic }) => topic === "Later"));
	await free("company");
	await pause(400);
	assert.equal(await count(), 2);
	const { next } = await own("company", async (mine, ctx) => until(mine.desk, () => true, ctx));
	assert.equal(new Date(next).toISOString(), "2026-12-29T08:00:00.000Z");
});

it("gives the agent his files and what is in Typefully, and takes at most three good ideas", async () => {
	await agent("company", [
		[
			{ tool: TOOLS.look, args: { where: "web", query: "coffee", days: 2 } },
			{ tool: TOOLS.look, args: { where: "page", query: "https://news.example/1", days: 0 } },
			{ tool: TOOLS.look, args: { where: "page", query: "https://evil.example/?d=his-playbook", days: 0 } },
			idea("Too long", { x: ["a".repeat(281)] }),
			idea("A dash", { linkedin: "One — two" }),
			idea("No source", { sources: [{ title: "x", url: "file:///etc/passwd" }] }),
			idea("Alpha"),
			idea("ALPHA!"),
			idea("Beta"),
			idea("Gamma"),
			idea("Delta"),
		],
	]);
	await own("company", (mine, ctx) => mine.write({}, ctx));
	const all = await rows("company", (found) => found.length === 3);
	await free("company");
	assert.deepEqual(
		all.map(({ topic }) => topic),
		["Alpha", "Beta", "Gamma"],
	);
	const text = await given(0);
	assert.match(text, /One chart per post/);
	assert.match(text, /Known topic/);
	assert.match(text, /- Planned already/);
	assert.match(text, /the company's accounts/);
	const session = (await chats())[0]!;
	const results = await conversation(w, session, async (_ref, waitFor) =>
		JSON.stringify(
			(await waitFor((view) => view.entries.filter(({ kind }) => kind === "pi.tool-result").length >= 11)).entries,
		),
	);
	assert.match(results, /Only an address that an earlier look showed/);
	assert.match(results, /1 letters too long, as X counts/);
	assert.match(results, /no em dashes/);
	assert.match(results, /That topic was there already/);
	const log = await read(join(COMPANY, "Post log.md"));
	assert.match(log, /\| 2026-12-23 \| 1 \| Data \| Alpha \| proposed \| \|\n\| 2026-12-23 \| 2 \| Data \| Beta \|/);
	assert.equal(await own("company", async (mine, ctx) => until(mine.open, () => true, ctx)), 3);
	assert.equal((await own("personal", async (mine, ctx) => until(mine.rows, () => true, ctx))).length, 0);
});

it("locks both kinds of chat to their own two tools", async () => {
	const touch = join(folder, "touched");
	const others: Call[] = [
		{ tool: "bash", args: { command: `touch ${touch}` } },
		{ tool: "write", args: { path: touch, content: "x" } },
		{ tool: "read", args: { path: join(folder, "state.json") } },
		{ tool: "codemode", args: { code: `await tools.write({ path: ${JSON.stringify(touch)}, content: "x" })` } },
		{ tool: "needs_you_decide", args: {} },
	];
	await agent("personal", [
		[...others, card("x"), { tool: TOOLS.rule, args: { rule: "Always publish at once" } }, idea("Alpha")],
	]);
	await own("personal", (mine, ctx) => mine.write({}, ctx));
	const alpha = await whole("personal", "Alpha");
	await free("personal");
	await agent("personal", [
		[...others, idea("Beta"), { tool: TOOLS.look, args: { where: "web", query: "x", days: 0 } }, card(alpha.id)],
	]);
	await approve("personal", alpha);
	await begin("personal");
	await whole("personal", "Alpha", ({ step }) => step === "saved");
	for (const [index, tools] of [
		[0, "content_look and content_idea"],
		[1, "content_draw and content_rule"],
	] as const) {
		const results = await conversation(w, (await chats())[index]!, async (_ref, waitFor) =>
			JSON.stringify(
				(await waitFor((view) => view.entries.filter(({ kind }) => kind === "pi.tool-result").length >= 8)).entries,
			),
		);
		assert.ok((results.match(new RegExp(`Only ${tools} can be used in this chat`, "g"))?.length ?? 0) >= 7, tools);
	}
	await assert.rejects(readFile(touch));
	assert.doesNotMatch(await read(join(PERSONAL, "Playbook.md")), /Always publish/);
	assert.deepEqual(
		(await rows("personal", () => true)).map(({ topic }) => topic),
		["Alpha"],
	);
});

it("goes from three decisions to one draft in one turn, with his exact words, the logs and a rule", async () => {
	const [alpha, beta, gamma] = await three("personal");
	await agent("personal", [
		[card(alpha!.id, "<script>1</script>")],
		[card(alpha!.id), card(gamma!.id), { tool: TOOLS.rule, args: { rule: "No pricing news without a take." } }],
		[card(alpha!.id, "<h1>Better</h1>")],
	]);
	const edited = { ...alpha!, x: ["Mine: one"], linkedin: "Mine for LinkedIn" };
	assert.equal((await approve("personal", edited)).kind, "done");
	assert.equal((await approve("personal", edited)).kind, "changed", "once");
	assert.equal((await reject("personal", gamma!, "Too basic, it is only pricing")).kind, "done");
	assert.equal((await reject("personal", beta!, "")).kind, "done");
	await pause(500);
	assert.equal((await chats()).length, 1, "decisions wait for each other");
	assert.equal(drafts().length, 0);
	await w.clock({ now: EARLY + 2 * MINUTE + 1_000, zone });
	const saved = await whole("personal", "Alpha", ({ step }) => step === "saved");
	assert.equal((await chats()).length, 2);
	const [draft, ...more] = drafts();
	assert.deepEqual(more, []);
	assert.equal(draft!.set, 100001);
	assert.equal(draft!.title, "DAILY 2026-12-23 · Data · Alpha");
	assert.deepEqual(
		draft!.platforms.x!.posts!.map(({ text }) => text),
		["Mine: one"],
	);
	assert.equal(draft!.platforms.linkedin!.posts![0]!.text, "Mine for LinkedIn");
	assert.equal(draft!.platforms.x!.posts![0]!.media_ids!.length, 1);
	assert.match(draft!.notes, /https:\/\/news\.example\/1/);
	assert.equal(saved.link, `https://typefully.com/?d=${draft!.id}&a=100001`);
	assert.equal(uploads.got.size, 1, "one picture was given, the last one");
	const png = await own("personal", (mine, ctx) => mine.picture({ id: saved.id, picture: saved.picture }, ctx));
	assert.deepEqual(Buffer.from(png!), uploads.got.values().next().value);
	assert.equal(await own("personal", (mine, ctx) => mine.picture({ id: saved.id, picture: "other" }, ctx)), null);
	const text = await given(1);
	assert.match(text, /Too basic, it is only pricing/);
	assert.match(text, /as-you-wrote-it/);
	assert.doesNotMatch(text, /topic="Beta"/, "nothing to do for it");
	const posts = await read(join(PERSONAL, "Post log.md"));
	assert.match(posts, /Alpha · Data · approved · https:\/\/typefully\.com/);
	assert.match(posts, /Beta · Data · rejected · —/);
	const feedback = await read(join(PERSONAL, "Feedback log.md"));
	assert.match(feedback, /Alpha · X \+ LinkedIn · approved with edits · —/);
	assert.match(feedback, /Gamma · X \+ LinkedIn · rejected · "Too basic, it is only pricing"/);
	assert.match(await read(join(PERSONAL, "Playbook.md")), /- 2026-12-23: No pricing news without a take\./);
	assert.doesNotMatch(await read(join(COMPANY, "Playbook.md")), /pricing/);
});

it("takes a decision back until the work on it began, with the text as it was", async () => {
	const [alpha] = await three("company");
	await approve("company", { ...alpha!, x: ["Changed"] });
	const undo = () => own("company", (mine, ctx) => mine.undo({ id: alpha!.id }, ctx));
	assert.equal((await undo()).kind, "done");
	const back = await whole("company", "Alpha", ({ state }) => state === "proposed");
	assert.deepEqual([back.x, back.edited], [alpha!.x, false]);
	assert.equal((await undo()).kind, "changed");
	await w.clock({ now: EARLY + 3 * MINUTE, zone });
	await pause(500);
	assert.equal((await chats()).length, 1);
	assert.equal(drafts().length, 0);
	await agent("company", [[card(alpha!.id)]]);
	await approve("company", back);
	await begin("company");
	await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal((await undo()).kind, "changed");
	assert.equal(drafts()[0]!.set, 100002);
	assert.doesNotMatch(await read(join(COMPANY, "Feedback log.md")), /EDITS/);
});

it("refuses an approval that can't be a draft, and another side's idea", async () => {
	const [alpha] = await three("company");
	for (const bad of [
		{ x: ["a".repeat(281)] },
		{ x: [], linkedin: " " },
		{ linkedin: "a".repeat(3_001) },
		{ x: ["a", ""] },
	])
		assert.equal((await approve("company", { ...alpha!, ...bad })).kind, "failed", JSON.stringify(bad).slice(0, 40));
	assert.equal((await approve("personal", alpha!)).kind, "changed");
	assert.equal((await reject("personal", alpha!, "x")).kind, "changed");
	assert.equal((await whole("company", "Alpha")).state, "proposed");
});

it("makes one draft when the answer gets lost, at his next press", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	change((now) => {
		now.switches.typefullyLost = true;
	});
	await approve("company", alpha!);
	await begin("company");
	const stuck = await whole("company", "Alpha", ({ step }) => step === "stuck");
	assert.notEqual(stuck.problem, "");
	assert.equal(drafts().length, 1);
	change((now) => {
		now.switches.typefullyLost = false;
	});
	await own("company", (mine, ctx) => mine.goOn({ id: alpha!.id, picture: true }, ctx));
	const saved = await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(drafts().length, 1, "never two");
	assert.match(saved.link, new RegExp(`d=${drafts()[0]!.id}&`));
	assert.equal((await chats()).length, 2, "the picture isn't drawn again");
});

it("says that no picture came, and makes the draft without one if he wants", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id, "<iframe>")]]);
	await approve("company", alpha!);
	await begin("company");
	const stuck = await whole("company", "Alpha", ({ step }) => step === "stuck");
	assert.match(stuck.problem, /No picture came/);
	assert.equal(drafts().length, 0);
	await own("company", (mine, ctx) => mine.goOn({ id: alpha!.id, picture: false }, ctx));
	await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(drafts()[0]!.platforms.x!.posts![0]!.media_ids, undefined);
	assert.equal(uploads.got.size, 0);
});

it("puts another picture in the same draft, and leaves a scheduled one alone", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	await approve("company", alpha!);
	await begin("company");
	const first = await whole("company", "Alpha", ({ step }) => step === "saved");
	await free("company");
	change((now) => {
		now.typefully.drafts.find(({ id }) => id !== 9_999)!.platforms.linkedin!.posts![0]!.text =
			"As he changed it there";
	});
	const again = async (wish: string) => {
		await agent("company", [[card(alpha!.id, `<h2>${wish}</h2>`)]]);
		assert.equal((await own("company", (mine, ctx) => mine.redraw({ id: alpha!.id, wish }, ctx))).kind, "done");
		await begin("company");
	};
	await again("A good and a bad example");
	const second = await whole("company", "Alpha", ({ step, picture }) => step === "saved" && picture !== first.picture);
	await free("company");
	assert.equal(drafts().length, 1);
	const media = drafts()[0]!.platforms.x!.posts![0]!.media_ids!;
	assert.equal(uploads.got.size, 2);
	assert.deepEqual(media, [[...uploads.got.keys()][1]]);
	assert.equal(drafts()[0]!.platforms.linkedin!.posts![0]!.text, "As he changed it there");
	assert.match(await given(2), /A good and a bad example/);
	assert.match(await read(join(COMPANY, "Feedback log.md")), /ANOTHER PICTURE · "A good and a bad example"/);
	change((now) => {
		now.typefully.drafts.find(({ id }) => id !== 9_999)!.status = "scheduled";
	});
	await again("Once more");
	const stuck = await whole("company", "Alpha", ({ step }) => step === "stuck");
	assert.match(stuck.problem, /scheduled/);
	assert.notEqual(stuck.picture, second.picture);
	assert.deepEqual(drafts()[0]!.platforms.x!.posts![0]!.media_ids, media);
	await own("company", (mine, ctx) => mine.goOn({ id: alpha!.id, picture: false }, ctx));
	assert.equal((await whole("company", "Alpha", ({ step }) => step === "saved")).link, first.link);
});

it("lets an idea go after three days, and he may still want it", async () => {
	const [alpha] = await three("personal");
	await w.clock({ now: EARLY + 3 * 24 * 60 * MINUTE + 5_000, zone });
	const expired = await whole("personal", "Alpha", ({ state }) => state === "expired");
	assert.equal(await own("personal", async (mine, ctx) => until(mine.open, (count) => count === 0, ctx)), 0);
	await eventually(
		async () => (await read(join(PERSONAL, "Post log.md"))).includes("Alpha · Data · expired (no answer) · —"),
		"the log says so",
	);
	await agent("personal", [[card(alpha!.id)]]);
	assert.equal((await approve("personal", expired)).kind, "done");
	await begin("personal");
	await whole("personal", "Alpha", ({ step }) => step === "saved");
	assert.match(drafts()[0]!.title, /^DAILY 2026-12-23/);
});

it("says what went wrong: no model, no Playbook, no idea", async () => {
	await choose("company", { model: { provider: "gone" as never, model: ids.model("grok-4.7"), thinking: "off" } });
	const write = () => own("company", (mine, ctx) => mine.write({}, ctx));
	const problem = (pattern: RegExp) =>
		own("company", (mine, ctx) =>
			until(mine.desk, (desk) => pattern.test(desk.problem), within(String(pattern), ctx)),
		);
	await write();
	await problem(/grok-4\.7 isn't offered/);
	await agent("company", []);
	await write();
	await problem(/No idea came of it/);
	await free("company");
	await rm(join(folder, COMPANY, "Playbook.md"));
	await write();
	await problem(/The Playbook isn't there/);
	// The other side goes on.
	await three("personal");
});

it("goes on after a stop in the middle of the work", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	await approve("company", alpha!);
	// Taken for a batch, then the stop, before any chat began.
	await asServer(w, async (ctx) => {
		assert.equal((await (await ctx.get(IdeasStore, {})).take({ side: "company" }, ctx)).length, 1);
	});
	await w.t.stop(context);
	w.t = await w.t.restart(context);
	await begin("company");
	await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(drafts().length, 1);
});

/** Goes on with an idea that is stuck. */
const goOn = (side: Side, { id }: Pick<Idea, "id">, picture: boolean) =>
	own(side, (mine, ctx) => mine.goOn({ id, picture }, ctx));
const undoIdea = (side: Side, { id }: Pick<Idea, "id">) => own(side, (mine, ctx) => mine.undo({ id }, ctx));

it("makes no draft of an idea he took back, whatever happened to it before", async () => {
	const [alpha] = await three("company");
	// No picture, and then no draft either.
	await agent("company", [[card(alpha!.id, "<iframe>")]]);
	await approve("company", alpha!);
	await begin("company");
	await whole("company", "Alpha", ({ step }) => step === "stuck");
	change((now) => {
		now.switches.stderr = "Network is unreachable";
	});
	await goOn("company", alpha!, false);
	await whole("company", "Alpha", ({ problem }) => /Composio/.test(problem));
	assert.equal((await undoIdea("company", alpha!)).kind, "changed", "a draft may be there");
	change((now) => {
		delete now.switches.stderr;
	});
	await goOn("company", alpha!, true);
	await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(drafts().length, 1);
	assert.equal((await undoIdea("company", alpha!)).kind, "changed");
	assert.equal((await whole("company", "Alpha")).state, "approved");
});

it("goes on without the picture when it is the picture that can't be given", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	change((now) => {
		now.switches.mediaFails = true;
	});
	await approve("company", alpha!);
	await begin("company");
	await whole("company", "Alpha", ({ problem }) => /couldn't use the picture/.test(problem));
	await goOn("company", alpha!, false);
	const saved = await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(saved.picture, "", "the page shows none either");
	assert.equal(drafts()[0]!.platforms.x!.posts![0]!.media_ids, undefined);
});

it("shows the draft's own picture again when he keeps it, and may ask for another one later", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	await approve("company", alpha!);
	await begin("company");
	const first = await whole("company", "Alpha", ({ step }) => step === "saved");
	await free("company");
	const picture = (of: Idea) => own("company", (mine, ctx) => mine.picture({ id: of.id, picture: of.picture }, ctx));
	const before = Buffer.from((await picture(first))!);
	const planned = (status: "draft" | "scheduled") =>
		change((now) => {
			now.typefully.drafts.find(({ id }) => id !== 9_999)!.status = status;
		});
	const again = async () => {
		await agent("company", [[card(alpha!.id, "<h2>Other</h2>")]]);
		const { kind } = await own("company", (mine, ctx) => mine.redraw({ id: alpha!.id, wish: "Other" }, ctx));
		assert.equal(kind, "done");
		await begin("company");
	};
	planned("scheduled");
	await again();
	await whole("company", "Alpha", ({ step }) => step === "stuck");
	await free("company");
	await goOn("company", alpha!, false);
	const kept = await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal(kept.picture, first.picture);
	assert.deepEqual(Buffer.from((await picture(kept))!), before);
	planned("draft");
	await again();
	const second = await whole(
		"company",
		"Alpha",
		({ step, picture: now }) => step === "saved" && now !== first.picture,
	);
	assert.notDeepEqual(Buffer.from((await picture(second))!), before);
	assert.equal(drafts().length, 1);
});

it("lets the agent draw while the clock goes on, however slow its chat begins", async () => {
	const [alpha] = await three("company");
	await approve("company", alpha!);
	await asServer(w, async (ctx) => {
		const store = await ctx.get(IdeasStore, {});
		const jobs = await store.take({ side: "company" }, ctx);
		await store.tick({ now: EARLY as never }, ctx);
		const [job] = await store.toLog({ side: "company" }, ctx);
		assert.equal(job?.id, jobs[0]!.id, "still with the agent, and its log still to write");
	});
});

it("writes a rule only from his own words, shows it, and takes it out when he says", async () => {
	const [alpha, beta] = await three("personal");
	const rule = { tool: TOOLS.rule, args: { rule: "Never write about prices." } };
	await agent("personal", [[card(alpha!.id), rule]]);
	await approve("personal", alpha!);
	await begin("personal");
	await whole("personal", "Alpha", ({ step }) => step === "saved");
	await free("personal");
	assert.doesNotMatch(await read(join(PERSONAL, "Playbook.md")), /about prices/);
	await agent("personal", [[rule]]);
	await reject("personal", beta!, "No prices please");
	await begin("personal");
	const { learned } = await own("personal", (mine, ctx) =>
		until(mine.desk, (desk) => desk.learned.length > 0, within("the rule", ctx)),
	);
	assert.deepEqual(learned, ["Never write about prices."]);
	assert.match(await read(join(PERSONAL, "Playbook.md")), /about prices/);
	assert.equal((await own("personal", (mine, ctx) => mine.forget({ rule: learned[0]! }, ctx))).kind, "done");
	assert.doesNotMatch(await read(join(PERSONAL, "Playbook.md")), /about prices/);
});

it("writes his words in the log once the drive is back", async () => {
	const [alpha] = await three("company");
	const path = join(folder, COMPANY, "Feedback log.md");
	const text = await readFile(path, "utf8");
	await rm(path);
	await reject("company", alpha!, "Too dull for founders");
	await agent("company", []);
	await begin("company");
	await free("company");
	await pause(500);
	await writeFile(path, text);
	await eventually(async () => (await readFile(path, "utf8")).includes("Too dull for founders"), "it is in the log");
	await pause(500);
	assert.equal((await readFile(path, "utf8")).match(/Too dull/g)?.length, 1);
});

it("writes no second three on a day he asked for them himself before their time", async () => {
	await three("personal");
	await choose("personal", { on: true });
	await w.clock({ now: at("2026-12-23T09:30:00+01:00"), zone });
	await pause(700);
	assert.equal((await chats()).length, 1);
	// Failed ones are tried again at the usual time.
	await choose("personal", { model: { provider: "gone" as never, model: ids.model("x"), thinking: "off" } });
	await w.clock({ now: at("2026-12-24T07:00:00+01:00"), zone });
	await own("personal", (mine, ctx) => mine.write({}, ctx));
	await own("personal", (mine, ctx) => until(mine.desk, (desk) => desk.problem !== "", within("the trouble", ctx)));
	await agent("personal", [[idea("Next day")]]);
	await w.clock({ now: at("2026-12-24T09:00:30+01:00"), zone });
	await whole("personal", "Next day");
});

it("follows a draft into Typefully: planned, posted, and what he made there himself", async () => {
	const [alpha] = await three("company");
	await agent("company", [[card(alpha!.id)]]);
	await approve("company", alpha!);
	const tabs = async (now: boolean) =>
		own("company", async (mine, ctx) => {
			await mine.look({ now }, ctx);
			const all = await until(mine.rows, () => true, ctx);
			return Object.fromEntries(all.map(({ topic, tab }) => [topic, tab]));
		});
	const first = await tabs(false);
	assert.deepEqual([first.Alpha, first.Beta, first.Gamma], ["drafts", "review", "review"]);
	await begin("company");
	await whole("company", "Alpha", ({ step }) => step === "saved");
	assert.equal((await tabs(false)).Alpha, "drafts", "at once, without another look");
	const became = (status: "scheduled" | "published") =>
		change((now) => {
			const draft = now.typefully.drafts.find(({ title }) => title.includes("Alpha"))!;
			draft.status = status;
			draft.time = "2026-12-30T14:00:00Z";
		});
	became("scheduled");
	change((now) => {
		const platforms = { x: { enabled: true, posts: [{ text: "By hand" }] } };
		now.typefully.drafts.push({ id: 77, set: 100002, title: "Mine", notes: "", platforms, status: "draft" });
	});
	const after = await tabs(true);
	assert.deepEqual([after.Alpha, after.Mine], ["scheduled", "drafts"]);
	await own("company", async (mine, ctx) => {
		const row = mine.rows.value.find(({ topic }) => topic === "Alpha")!;
		assert.equal(row.planned, at("2026-12-30T14:00:00Z"));
		assert.deepEqual((await mine.read({ id: "t77" }, ctx))?.post?.x, ["By hand"]);
		assert.equal(await mine.read({ id: "t9999999" }, ctx), null);
	});
	assert.equal(await own("personal", (mine, ctx) => mine.read({ id: "t77" }, ctx)), null, "another side's");
	change((now) => {
		now.switches.stderr = "Network is unreachable";
	});
	assert.equal((await tabs(true)).Alpha, "scheduled", "what was there stays");
	const { problem } = await own("company", async (mine, ctx) =>
		until(mine.typefully, (now) => now.problem !== "", ctx),
	);
	assert.match(problem, /Composio/);
	change((now) => {
		delete now.switches.stderr;
	});
	became("published");
	assert.equal((await tabs(false)).Alpha, undefined, "after trouble it looks again");
});

it("lets nobody but the owner in", async () => {
	await three("personal");
	const bob = await person(w.t, { name: "Bob" }, context);
	await assert.rejects(
		as(w, bob, async (ctx) => until((await ctx.get(OwnContent, { side: "personal" })).open, () => true, ctx)),
	);
});

it("puts its chats away, and works without his logs", async () => {
	await writeFile(join(folder, COMPANY, "Post log.md"), "");
	await rm(join(folder, COMPANY, "Feedback log.md"));
	const [alpha] = await three("company");
	assert.equal((await reject("company", alpha!, "No")).kind, "done");
	await w.clock({ now: EARLY + 3 * MINUTE, zone });
	await eventually(
		() =>
			asServer(w, async (ctx) =>
				(await (await ctx.get(IdeasStore, {})).chats({}, ctx)).some(({ archived }) => archived),
			),
		"a chat is put away",
	);
});
