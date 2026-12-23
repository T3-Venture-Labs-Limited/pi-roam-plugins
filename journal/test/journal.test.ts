// The journal on a real server with a made-up vault: a morning and an evening, the reminders on a set clock, and who may
// read it.

import assert from "node:assert/strict";
import { chmod, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, until } from "@earendil-works/pi-roam/v1";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import { NOTHING_TYPED, type Today, type Typed } from "../own.ts";
import { JournalStore } from "../store.ts";
import { manyDays, noteOf } from "./fakes.ts";
import { asServer, type Clock, eventually, journal, send, told, type World, world } from "./world.ts";

const PARIS = "Europe/Paris";
const JAKARTA = "Asia/Jakarta";
/** `2026-12-22T09:00` in Paris. */
const at = (time: string, zone = PARIS): Clock => ({
	now: Temporal.PlainDateTime.from(time).toZonedDateTime(zone).epochMilliseconds,
	zone,
});

let w: World;
afterEach(async () => {
	await w?.close();
});
const start = async (time: string, days: Record<string, string> = {}, zone = PARIS) => {
	w = await world({}, {}, at(time, zone), days);
};
const today = (done: (now: Today) => boolean = ({ story }) => story !== null): Promise<Today> =>
	journal(w, (own, ctx) => until(own.today, done, within("the day", ctx)));
const note = (day: string) => readFile(join(w.journal, `${day}.md`), "utf8");
const typed = (more: Partial<Typed>): Typed => ({ ...NOTHING_TYPED, ...more });
const due = (is: string) =>
	journal(w, (own, ctx) => until(own.due, (now) => now === is, within(`the mark ${JSON.stringify(is)}`, ctx)));
/** Long enough for several looks at the clock. */
const looks = () => new Promise((resolve) => setTimeout(resolve, 500));

it("keeps a morning and an evening in the note, and asks the next morning about nothing", async () => {
	await start("2026-12-22T09:00", { "2026-12-22": noteOf("2026-12-22", [], "- From Obsidian.") });
	const first = await today();
	assert.equal(first.slot, "morning");
	assert.equal(first.question, first.story!.id === "lamp" ? "What is still in the dark?" : "");
	const morning = typed({
		body: "Tired",
		answer: "The cellar.\nAnd the attic.",
		when: "I had tea",
		what: "call Mara",
	});
	const { kind } = await journal(w, async (own, ctx) => {
		await until(own.today, ({ story }) => story !== null, ctx);
		await own.habit({ day: "2026-12-22", name: "Water the plants", done: true }, ctx);
		return send(own, "finish", { day: "2026-12-22", slot: "morning", typed: morning }, ctx);
	});
	assert.equal(kind, "done");
	const written = await note("2026-12-22");
	assert.ok(written.includes("- [x] Water the plants"));
	assert.ok(
		written.includes(
			"- From Obsidian.\n\n### Morning\n\n- Body: tired.\n- Story: Lamp (A made-up book, page 4)\n- What is still in the dark?\n  The cellar.\n  And the attic.\n- Promise: When I had tea, I will call Mara.\n",
		),
		written,
	);
	assert.equal((await today(({ morning }) => morning.done)).promise.text, "When I had tea, I will call Mara.");

	// Changed his mind: its own lines are replaced, his stay.
	await journal(w, (own, ctx) =>
		send(own, "finish", { day: "2026-12-22", slot: "morning", typed: { ...morning, what: "write Mara" } }, ctx),
	);
	assert.ok(!(await note("2026-12-22")).includes("call Mara"));

	await w.clock(at("2026-12-22T22:00"));
	const evening = await today(({ slot }) => slot === "evening");
	assert.equal(evening.evening.done, false);
	assert.equal(evening.exercise!.id, "breathe");
	await journal(w, async (own, ctx) => {
		await own.kept({ day: "2026-12-22", kept: "partly", block: "Low energy" }, ctx);
		await send(
			own,
			"finish",
			{ day: "2026-12-22", slot: "evening", typed: typed({ line: "A good day.", exercise: true }) },
			ctx,
		);
	});
	assert.ok(
		(await note("2026-12-22")).includes(
			"### Evening\n\n- Promise kept: partly. In the way: Low energy.\n- A good day.\n- Exercise: Breathe slowly.\n",
		),
		await note("2026-12-22"),
	);
	await w.clock(at("2026-12-23T09:00"));
	const next = await today(({ day }) => day === "2026-12-23");
	assert.equal(next.open, null);
	assert.notEqual((await today(({ day, story }) => day === "2026-12-23" && story !== null)).story!.id, "lamp");
});

it("asks about an open promise the next morning, and writes the answer into its own day", async () => {
	await start("2026-12-22T09:00");
	await today();
	await journal(w, (own, ctx) =>
		send(own, "finish", { day: "2026-12-22", slot: "morning", typed: typed({ short: true, what: "call" }) }, ctx),
	);
	await w.clock(at("2026-12-23T09:00"));
	const { open } = await today(({ day }) => day === "2026-12-23");
	assert.deepEqual(open, { day: "2026-12-22", text: "I will call.", kept: "", block: "" });
	await journal(w, (own, ctx) => own.kept({ day: "2026-12-22", kept: "yes", block: "" }, ctx));
	await today((now) => now.open === null);
	assert.ok((await note("2026-12-22")).includes("- Promise kept: yes.\n"));
	await assert.rejects(note("2026-12-23"), "nothing was written into today");
	// Five days later nobody asks about it.
	await w.clock(at("2026-12-28T09:00"));
	assert.equal((await today(({ day }) => day === "2026-12-28")).open, null);
});

it("counts half past midnight as the evening before", async () => {
	await start("2026-12-23T00:30");
	const now = await today();
	assert.deepEqual([now.day, now.slot], ["2026-12-22", "evening"]);
	await w.clock(at("2026-12-23T04:01"));
	assert.equal((await today(({ day }) => day === "2026-12-23")).slot, "morning");
});

it("shows within a moment what he changes in Obsidian", async () => {
	await start("2026-12-22T09:00", manyDays("2026-12-21"));
	await today();
	const before = await note("2026-12-21");
	await journal(w, async (own, ctx) => {
		await until(own.board, ({ days }) => days.at(-2)!.done.join() === "false,true,false,true", within("21 Dec", ctx));
		// As editors save: a new file in the old one's place.
		await writeFile(join(w.journal, "x.tmp"), before.replace("- [ ] Read", "- [x] Read"));
		await rename(join(w.journal, "x.tmp"), join(w.journal, "2026-12-21.md"));
		await until(
			own.board,
			({ days }) => days.at(-2)!.done.join() === "false,true,true,true",
			within("the tick", ctx),
		);
	});
});

it("reminds once at each time by the computer's clock, also in another country", async () => {
	await start("2026-12-22T10:59", {}, JAKARTA);
	await today();
	await looks();
	assert.deepEqual(await told(w), []);
	await w.clock(at("2026-12-22T11:00", JAKARTA));
	await due("morning");
	await looks();
	assert.deepEqual(await told(w), ["Your morning journal"]);
	// He lands in Paris: 11:00 comes again there on the same day, and he isn't told twice.
	await w.clock(at("2026-12-22T08:00"));
	await due("");
	await w.clock(at("2026-12-22T11:01"));
	await due("morning");
	await looks();
	assert.equal((await told(w)).length, 1);
	await w.clock(at("2026-12-22T21:00"));
	await due("evening");
	await eventually(async () => (await told(w)).length === 2, "the evening's");
	// And back.
	await w.clock(at("2026-12-23T11:00", JAKARTA));
	await due("morning");
	await eventually(async () => (await told(w)).length === 3, "the next morning's");
	assert.deepEqual(await told(w), ["Your morning journal", "Your evening journal", "Your morning journal"]);
});

it("doesn't remind of what is done, nor hours too late, nor when he switched it off", async () => {
	await start("2026-12-22T09:00");
	await today();
	await journal(w, (own, ctx) =>
		send(own, "finish", { day: "2026-12-22", slot: "morning", typed: typed({ what: "call" }) }, ctx),
	);
	await w.clock(at("2026-12-22T11:00"));
	await due("");
	// Asleep from the evening until 00:30.
	await w.clock(at("2026-12-23T00:30"));
	await due("evening");
	await looks();
	assert.deepEqual(await told(w), []);
	await journal(w, (own, ctx) => own.choose({ ...own.settings.value, remind: false }, ctx));
	await w.clock(at("2026-12-23T11:00"));
	await due("morning");
	await looks();
	assert.deepEqual(await told(w), []);
	// Another time of his own, after the clocks went forward in March.
	await journal(w, (own, ctx) =>
		own.choose({ ...own.settings.value, remind: true, times: { morning: "08:15", evening: "22:00" } }, ctx),
	);
	await w.clock(at("2027-03-28T08:14"));
	await today(({ day }) => day === "2027-03-28");
	await due("");
	await w.clock(at("2027-03-28T08:15"));
	await due("morning");
	await eventually(async () => (await told(w)).length === 1, "at 08:15");
});

it("goes through the stories without repeating one, and leaves out what he doesn't want", async () => {
	await start("2026-12-22T09:00");
	const seen = [(await today()).story!.id];
	for (const never of [true, false, false]) {
		await journal(w, (own, ctx) => own.another({ never }, ctx));
		seen.push((await today(({ story }) => story !== null && story.id !== seen.at(-1))).story!.id);
	}
	assert.equal(new Set(seen).size, 4, seen.join());
	// Round again, without the first.
	await journal(w, (own, ctx) => own.another({ never: false }, ctx));
	const again = (await today(({ story }) => story!.id !== seen.at(-1))).story!.id;
	assert.ok(again !== seen[0] && seen.includes(again));
	await w.clock(at("2026-12-23T09:00"));
	assert.notEqual((await today(({ day, story }) => day === "2026-12-23" && story !== null)).story!.id, seen[0]);
});

it("doesn't bring back the next day what he passed over", async () => {
	await start("2026-12-22T09:00");
	const first = (await today()).story!.id;
	await journal(w, (own, ctx) => own.another({ never: false }, ctx));
	const second = (await today(({ story }) => story!.id !== first)).story!.id;
	await w.clock(at("2026-12-23T09:00"));
	const next = (await today(({ day, story }) => day === "2026-12-23" && story !== null)).story!.id;
	assert.ok(![first, second].includes(next), next);
});

it("keeps what he typed for another device, and through a failed save", async () => {
	await start("2026-12-22T09:00", { "2026-12-22": noteOf("2026-12-22") });
	await today();
	const half = typed({ step: "question", answer: "Half a thou" });
	await journal(w, (own, ctx) => send(own, "typed", { day: "2026-12-22", slot: "morning", typed: half }, ctx));
	assert.deepEqual((await today(({ morning }) => morning.typed !== null)).morning.typed, half);
	await chmod(w.journal, 0o555);
	try {
		const outcome = await journal(w, (own, ctx) =>
			send(own, "finish", { day: "2026-12-22", slot: "morning", typed: { ...half, what: "call" } }, ctx),
		);
		assert.equal(outcome.kind, "failed");
		assert.match(outcome.why, /EACCES|permission/i);
	} finally {
		await chmod(w.journal, 0o755);
	}
	const after = await today();
	assert.deepEqual([after.morning.done, after.morning.typed], [false, half]);
	assert.equal(await note("2026-12-22"), noteOf("2026-12-22"));
});

it("never lets an older page write over a newer one, nor two presses write twice", async () => {
	await start("2026-12-22T09:00");
	await today();
	const at22 = { day: "2026-12-22", slot: "morning" } as const;
	const phone = typed({ step: "done", answer: "From the phone.", what: "call" });
	await journal(w, async (own, ctx) => {
		assert.equal((await own.finish({ ...at22, typed: phone, from: 0 }, ctx)).kind, "done");
		const late = await own.finish({ ...at22, typed: typed({ short: true, what: "rest" }), from: 0 }, ctx);
		assert.deepEqual([late.kind, late.version, late.typed], ["changed", 1, phone]);
		assert.equal((await own.typed({ ...at22, typed: typed({}), from: 0 }, ctx)).kind, "changed");
		const both = await Promise.all(
			[1, 1].map((from) => own.finish({ ...at22, typed: { ...phone, what: "write" }, from }, ctx)),
		);
		assert.deepEqual(both.map(({ kind }) => kind).sort(), ["changed", "done"]);
	});
	const text = await note("2026-12-22");
	assert.equal(text.match(/From the phone\./g)!.length, 1);
	assert.equal(text.match(/- Promise: /g)!.length, 1);
});

it("offers what he didn't finish for a week, until he goes on or leaves it", async () => {
	await start("2026-12-22T23:00");
	await today();
	const half = typed({ step: "line", line: "Half a" });
	await journal(w, (own, ctx) => send(own, "typed", { day: "2026-12-22", slot: "evening", typed: half }, ctx));
	await w.clock(at("2026-12-23T04:01"));
	const before = await journal(w, (own, ctx) =>
		until(own.before, (now) => now !== null, within("the day before", ctx)),
	);
	assert.deepEqual([before!.day, before!.slot, before!.evening.typed], ["2026-12-22", "evening", half]);
	await journal(w, (own, ctx) =>
		send(
			own,
			"finish",
			{ day: "2026-12-22", slot: "evening", typed: { ...half, step: "done", line: "Half a day." } },
			ctx,
		),
	);
	assert.ok((await note("2026-12-22")).includes("- Half a day."));
	await assert.rejects(note("2026-12-23"));
	await journal(w, async (own, ctx) => {
		await until(own.before, (now) => now === null, within("nothing left", ctx));
		await send(own, "typed", { day: "2026-12-23", slot: "morning", typed: half }, ctx);
	});
	await w.clock(at("2026-12-24T09:00"));
	await journal(w, async (own, ctx) => {
		await until(own.before, (now) => now?.day === "2026-12-23", within("23 December", ctx));
		await own.leave({ day: "2026-12-23", slot: "morning" }, ctx);
		await until(own.before, (now) => now === null, within("left", ctx));
	});
});

it("asks about the newest promise without an answer, and forgets what was typed after two weeks", async () => {
	const promise = (kept: string) => `### Morning\n\n- Promise: I will call.${kept}`;
	await start("2026-12-22T09:00", {
		"2026-12-20": noteOf("2026-12-20", [], promise("")),
		"2026-12-21": noteOf("2026-12-21", [], promise("\n\n### Evening\n\n- Promise kept: yes.")),
	});
	assert.equal((await today()).open?.day, "2026-12-20");
	await journal(w, (own, ctx) =>
		send(
			own,
			"finish",
			{ day: "2026-12-22", slot: "morning", typed: typed({ step: "done", answer: "Private words." }) },
			ctx,
		),
	);
	const rows = () => asServer(w, async (ctx) => (await ctx.get(JournalStore, {})).slots.value);
	assert.ok(JSON.stringify(await rows()).includes("Private words."));
	await w.clock(at("2027-01-06T09:00"));
	await eventually(async () => !JSON.stringify(await rows()).includes("Private words."), "it is forgotten");
	assert.ok((await note("2026-12-22")).includes("Private words."));
});

it("says so when the vault isn't there, and goes on once it is", async () => {
	await start("2026-12-22T09:00");
	await today();
	await rename(w.journal, `${w.journal}-away`);
	assert.match((await today(({ problem }) => problem !== "")).problem, /ENOENT/);
	await rename(`${w.journal}-away`, w.journal);
	await today(({ problem }) => problem === "");
	await rm(join(w.journal, "Stories.md"));
	const without = await today(({ story }) => story === null);
	assert.equal(without.problem, "");
	await journal(w, (own, ctx) => until(own.trouble, ({ lists }) => /Stories\.md/.test(lists), within("why", ctx)));
});

it("is closed to everyone but the owner", async () => {
	await start("2026-12-22T09:00");
	const bob = await person(w.t, { name: "Bob" }, context);
	await assert.rejects(
		journal(w, (own, ctx) => until(own.today, () => true, ctx), bob),
		(error) => isChordError(error, "forbidden"),
	);
	await assert.rejects(
		journal(w, (own, ctx) => own.habit({ day: "2026-12-22", name: "Water the plants", done: true }, ctx), bob),
		(error) => isChordError(error, "forbidden"),
	);
	await assert.rejects(note("2026-12-22"));
});
