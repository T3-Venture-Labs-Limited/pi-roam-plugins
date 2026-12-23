// The two Inboxes on a real server: each conversation on one side, light lists, the conversation on demand, who may
// read, where the Inboxes are made, and that nothing of the page before stays.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import { CompanyInbox, PersonalInbox } from "../contract.ts";
import type { PlaceId } from "../places/types.ts";
import { PLACES } from "../places/types.ts";
import { channelsOf, placesOf, SIDES, sideOf } from "../sides.ts";
import { TalksStore, talkId } from "../talks-store.ts";
import { asServer, eventually, inbox, ROOT, type World, world } from "./world.ts";

const EARLY = Date.parse("2026-12-22T09:00:00+01:00");
const LONG = `First words. ${"a long message that goes on ".repeat(60)}`;

let w: World;
beforeEach(async () => {
	w = await world({}, {}, { now: EARLY, zone: "Europe/Paris" });
});
afterEach(async () => {
	await w?.close();
});

const talking = (place: PlaceId, key: string, more: object = {}) => ({
	place,
	account: place,
	key,
	who: `Person ${key}`,
	subject: "",
	link: "",
	to: [],
	cc: [],
	version: `${key}-v1`,
	messages: Array.from({ length: 8 }, (_, at) => ({
		id: `${key}-${at}`,
		mine: at % 2 === 0,
		who: `Person ${key}`,
		text: LONG,
		at: EARLY - (8 - at) * 60_000,
	})),
	bulk: false,
	mailId: "",
	mention: "",
	...more,
});

const found = (...conversations: object[]) =>
	asServer(w, async (ctx) => {
		const store = await ctx.get(TalksStore, {});
		for (const conversation of conversations)
			await store.found({ conversation: conversation as never, now: EARLY as EpochMs }, ctx);
	});

it("puts every place on one side, and each channel of a side in its filter", () => {
	assert.deepEqual([...placesOf("personal"), ...placesOf("company")].sort(), [...PLACES].sort());
	assert.deepEqual(placesOf("company"), ["contact@example.com", "instagram"]);
	assert.deepEqual(channelsOf("personal"), ["email", "whatsapp", "linkedin", "x", "slack"]);
	assert.deepEqual(channelsOf("company"), ["email", "instagram"]);
});

it("shows a conversation in one Inbox only, with its number, and reads it there alone", async () => {
	await found(
		talking("contact@example.com", "nadia", { subject: "A first order" }),
		talking("whatsapp", "mara"),
		talking("instagram", "kim"),
	);
	for (const side of SIDES) {
		const [rows, unsorted, counts] = await inbox(
			w,
			async (own, ctx) => [
				await until(own.reply, (all) => all.length === 1, within("its row", ctx)),
				await until(own.unsorted, () => true, ctx),
				await until(own.counts, () => true, ctx),
			],
			side,
		);
		assert.ok([...rows, ...unsorted].every(({ place }) => sideOf(place) === side));
		assert.equal(counts.reply, 1);
		assert.equal(counts.unsorted, side === "company" ? 1 : 0);
	}
	const mara = talkId({ account: "whatsapp", key: "mara" });
	const read = await inbox(w, (own, ctx) => own.read({ talk: mara }, ctx));
	assert.equal(read!.talk.messages.length, 8);
	assert.equal(await inbox(w, (own, ctx) => own.read({ talk: mara }, ctx), "company"), null);
	// Its mark changes with what the page shows of it, and only then.
	const mark = () => inbox(w, async (own, ctx) => (await until(own.reply, (all) => all.length > 0, ctx))[0]!.mark);
	const before = await mark();
	assert.equal(before, read!.mark);
	await found(talking("whatsapp", "mara"));
	assert.equal(await mark(), before);
	await found(talking("whatsapp", "mara", { version: "mara-v2" }));
	await eventually(async () => (await mark()) !== before, "another mark");
});

it("holds 300 waiting people in under 100 kB, with a line of each message at most", async () => {
	await found(...Array.from({ length: 300 }, (_, at) => talking("linkedin", `p${at}`)));
	const rows = await inbox(w, (own, ctx) => until(own.reply, (all) => all.length === 300, within("300 rows", ctx)));
	const size = Buffer.byteLength(JSON.stringify(rows));
	assert.ok(size < 100_000, `${size} bytes`);
	assert.ok(rows.every(({ line }) => line.length <= 120 && line.startsWith("First words.")));
});

it("puts the important ones first, then the newest", async () => {
	await found(
		talking("whatsapp", "old", { messages: [{ id: "1", mine: false, who: "Old", text: "Hi", at: EARLY - 9_000 }] }),
		talking("whatsapp", "new", { messages: [{ id: "2", mine: false, who: "New", text: "Hi", at: EARLY - 1_000 }] }),
		talking("x", "vip", { messages: [{ id: "3", mine: false, who: "Vip", text: "Hi", at: EARLY - 90_000 }] }),
	);
	await asServer(w, async (ctx) => {
		const store = await ctx.get(TalksStore, {});
		assert.equal((await store.ask({ now: EARLY as EpochMs }, ctx)).length, 3);
		await store.decide(
			{
				item: talkId({ account: "x", key: "vip" }),
				version: "vip-v1",
				verdict: "reply",
				important: true,
				reason: "",
				draft: "Hello",
				title: "",
				priority: 2,
			},
			ctx,
		);
	});
	const rows = await inbox(w, (own, ctx) =>
		until(own.reply, (all) => all.some(({ group }) => group === "important"), within("the order", ctx)),
	);
	assert.deepEqual(
		rows.map(({ who }) => who),
		["Person vip", "Person new", "Person old"],
	);
});

it("keeps a mail he has a suggestion for among the replies when they write again", async () => {
	const mail = (version: string) => talking("contact@example.com", "nadia", { subject: "A first order", version });
	const item = talkId({ account: "contact@example.com", key: "nadia" });
	const said = { item, important: true, reason: "", title: "", priority: 2 } as const;
	await found(mail("v1"));
	const store = <T>(fn: (store: Reference<typeof TalksStore>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		asServer(w, async (ctx) => fn(await ctx.get(TalksStore, {}), ctx));
	await store((talks, ctx) => talks.ask({ now: EARLY as EpochMs }, ctx));
	await store((talks, ctx) => talks.decide({ ...said, version: "v1", verdict: "reply", draft: "Hello" }, ctx));
	await found(mail("v2"));
	const row = () => inbox(w, async (own, ctx) => (await until(own.reply, () => true, ctx))[0], "company");
	assert.equal((await row())?.group, "important");
	// It is asked for at once, as any new message, and may turn out to need no reply.
	const [asked] = await store((talks, ctx) => talks.ask({ now: EARLY as EpochMs }, ctx));
	assert.equal(asked?.version, "v2");
	assert.equal(asked?.again, null);
	await store((talks, ctx) => talks.decide({ ...said, version: "v2", verdict: "skip", draft: "" }, ctx));
	await eventually(async () => (await row()) === undefined, "it left the replies");
});

it("empties what the page before kept of his chats", async () => {
	await w.t.stop(context);
	const file = readdirSync(w.t.dataDir, { recursive: true, encoding: "utf8" }).find((each) =>
		/(^|\/)(server|chord|store|roam)[^/]*\.(db|sqlite)$/.test(each),
	)!;
	const old = '"superdao.needs-you.chats:superdao.needs-you.outbox"';
	const open = <T>(fn: (db: DatabaseSync) => T): T => {
		const db = new DatabaseSync(join(w.t.dataDir, file));
		try {
			return fn(db);
		} finally {
			db.close();
		}
	};
	const count = () => open((db) => Number(db.prepare(`select count(*) as n from ${old}`).get()!.n));
	open((db) => {
		const columns = db.prepare(`pragma table_info(${old})`).all() as { name: string; type: string }[];
		const put = db.prepare(
			`insert into ${old} (${columns.map(({ name }) => `"${name}"`)}) values (${columns.map(() => "?")})`,
		);
		db.exec("begin");
		for (let at = 0; at < 1_200; at++)
			put.run(...columns.map(({ name, type }) => (type === "INTEGER" ? 1 : `${name}-${at}`)));
		db.exec("commit");
	});
	assert.equal(count(), 1_200);
	w.t = await w.t.restart(context);
	await eventually(() => count() === 0, "the old table is empty");
});

it("lets nobody but the owner in", async () => {
	await found(talking("whatsapp", "mara"));
	const bob = await person(w.t, { name: "Bob" }, context);
	for (const side of SIDES)
		await assert.rejects(
			inbox(w, async (own, ctx) => until(own.counts, () => true, ctx), side, bob),
			(error: Error) => !error.message.includes("mara"),
		);
});

/** Where the Inboxes are, once both are made. */
const homes = () =>
	asServer(w, async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const ids = [thingIdFor(pi, PersonalInbox, "inbox"), thingIdFor(pi, CompanyInbox, "inbox")];
		await eventually(async () => (await things.factsOf({ rows: ids }, ctx)).length === 2, "both Inboxes");
		return { pi, facts: await things.factsOf({ rows: ids }, ctx) };
	});

it("makes both Inboxes at the top without the folders, once, also after a restart", async () => {
	const before = await homes();
	await w.t.stop(context);
	w.t = await w.t.restart(context);
	assert.deepEqual(
		(await homes()).facts.map(({ row }) => row),
		before.facts.map(({ row }) => row),
	);
});

it("names no colour, size or font of its own: the theme's alone", () => {
	const css = readFileSync(new URL("page/inbox.module.css", `file://${ROOT}`), "utf8").replace(
		/\/\*[\s\S]*?\*\//g,
		"",
	);
	assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|oklch|color-mix)\(/i);
	assert.doesNotMatch(css, /font-family|font-size|font:\s*[^vi\s]/);
	assert.doesNotMatch(css, /\d+px/);
});
