// What the second review found on the server: taking words out again, stopping the guide, and notes that can't be read.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { ANSWER, NOTHING_TYPED, PLAN, type Today, type Typed } from "../own.ts";
import { JournalStore } from "../store.ts";
import { noteOf } from "./fakes.ts";
import { asServer, type Clock, eventually, journal, send, type World, world } from "./world.ts";

const zone = "Europe/Paris";
const at = (time: string): Clock => ({
	now: Temporal.PlainDateTime.from(time).toZonedDateTime(zone).epochMilliseconds,
	zone,
});
let w: World;
afterEach(async () => {
	await w?.close();
});
const today = (done: (now: Today) => boolean): Promise<Today> =>
	journal(w, (own, ctx) => until(own.today, done, within("the day", ctx)));
const typed = (more: Partial<Typed>): Typed => ({ ...NOTHING_TYPED, ...more });
const D = "2026-12-22";
async function start(
	time: string,
	script: string[],
	days = { "2026-12-21": noteOf("2026-12-21", [1], "- SECRET WORDS.") },
) {
	w = await world({}, {}, at("2026-12-19T04:10"), days);
	const pi = await asServer(w, async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(w.t, { workspace: pi, by: w.owner, script }, context);
	await journal(w, (own, ctx) =>
		own.choose({ ...own.settings.value, model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx),
	);
	await w.clock(at(time));
	return pi;
}
const plan = { story: "well", why: "", days: [], question: "Where?", exercise: "phone", opening: "" };

import { writeFile } from "node:fs/promises";
import { Guide } from "../guide.ts";

const note = (day: string) => readFile(join(w.journal, `${day}.md`), "utf8");
const guide = () => asServer(w, async (ctx) => (await ctx.get(JournalStore, {})).guide.value);
const _chatsOf = () => asServer(w, async (ctx) => (await ctx.get(JournalStore, {})).chats({}, ctx));
const plain = async (time: string, days = {}) => {
	w = await world({}, {}, at(time), days);
	await journal(w, (own, ctx) => own.choose({ ...own.settings.value, guide: false }, ctx));
	await today((n) => n.story !== null);
};
it("taking something out of a finished check-in takes it out of the note", async () => {
	await plain(`${D}T09:00`);
	const full = typed({ body: "Tired", answer: "PRIVATE THOUGHT", what: "call" });
	await journal(w, (own, ctx) => send(own, "finish", { day: D, slot: "morning", typed: full }, ctx));
	const _out = await journal(w, (own, ctx) =>
		send(own, "finish", { day: D, slot: "morning", typed: { ...full, body: "", answer: "" }, from: 1 }, ctx),
	);
	assert.ok(!(await note(D)).includes("PRIVATE THOUGHT"), await note(D));
});
it("an exercise unticked again leaves the note", async () => {
	await plain(`${D}T22:00`);
	await journal(w, (own, ctx) =>
		send(own, "finish", { day: D, slot: "evening", typed: typed({ line: "A day.", exercise: true }) }, ctx),
	);
	await journal(w, (own, ctx) =>
		send(own, "finish", { day: D, slot: "evening", typed: typed({ line: "A day." }), from: 1 }, ctx),
	);
	assert.ok(!(await note(D)).includes("Exercise:"), await note(D));
});
it("switching the guide off while its chat is being made sends no notes", async () => {
	await start(`${D}T04:30`, [callAnswer(ANSWER, { text: "Hello.", days: [] }), "Done."]);
	await today((n) => n.day === D && n.story !== null);
	await journal(w, async (own, ctx) => {
		await send(own, "finish", { day: D, slot: "evening", typed: typed({ line: "SECRET LINE" }) }, ctx);
		await eventually(async () => (await guide()).workingAt !== 0, "it began");
		await own.choose({ ...own.settings.value, guide: false }, ctx);
	});
	const _off = await guide();
	let sentTo = "";
	for (let i = 0; i < 60; i++) {
		const g = await guide();
		if (g.session !== "" && g.workingAt !== 0) {
			sentTo = g.session;
			break;
		}
		await new Promise((r) => setTimeout(r, 50));
	}
	if (sentTo) {
		const { conversation, inputs } = await import("./world.ts");
		const _said = await conversation(w, sentTo as never, async (_r, waitFor) =>
			inputs(await waitFor((v) => inputs(v).length > 0)).join(),
		);
	}
	const _row = await asServer(w, async (ctx) =>
		(await ctx.get(JournalStore, {})).one({ day: D, slot: "evening" }, ctx),
	);
	assert.equal(sentTo, "", "the chat went on, with his notes, after he switched it off");
});
it("tidy leaves alone the chat that is just being started", async () => {
	await start(`${D}T04:30`, []);
	await today((n) => n.day === D && n.story !== null);
	const { makeWorkspace } = await import("@earendil-works/pi-roam/v1/server");
	const { SessionWorkspace } = await import("@earendil-works/pi-roam/v1/sessions");
	const { sessionOf } = await import("@earendil-works/pi-roam/v1");
	const left = await asServer(w, async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const store = await ctx.get(JournalStore, {});
		await store.guided(
			{
				...store.guide.value,
				workingAt: at(`${D}T04:30`).now as never,
				session: "" as never,
				job: { what: "answer", day: D, slot: "evening", entry: "" },
			},
			ctx,
		);
		const made = sessionOf(
			(
				await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: pi,
						name: "Journal x",
						input: { model: null, shared: false, location: null } as never,
						by: { kind: "plugin", plugin: "superdao.journal" } as never,
					},
					ctx,
				)
			).workspace,
		);
		await store.started({ session: made, now: 1 as never }, ctx);
		await (await ctx.get(Guide, {})).tidy({}, ctx);
		return (await things.factsOf({ rows: [made] }, ctx)).length;
	});
	assert.equal(left, 1, "deleted between being made and being given its work");
});
it("one note that isn't UTF-8 doesn't stop the guide", async () => {
	await start(`${D}T04:30`, [callAnswer(PLAN, plan), "Done."]);
	await writeFile(join(w.journal, "2026-12-15.md"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
	await w.clock(at(`${D}T07:00`));
	await eventually(async () => (await guide()).tried.length > 0 && (await guide()).workingAt === 0, "a try");
	assert.equal((await guide()).problem, "");
});
it("keeping an answer that ends with a question mark", async () => {
	await plain(`${D}T22:00`);
	await asServer(w, async (ctx) =>
		(await ctx.get(JournalStore, {})).slot(
			{ day: D, slot: "evening", answer: { state: "ready", text: "What helped?", kept: false, seen: false } },
			ctx,
		),
	);
	await journal(w, (own, ctx) => own.keepAnswer({ day: D, slot: "evening" }, ctx));
	assert.ok(!(await note(D)).includes("?."), "ends in ?.");
});
