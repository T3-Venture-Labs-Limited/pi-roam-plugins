// The page's object on a real server: his notes for the Pi's owner, nothing for anyone else, and what a message would get.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { OwnMemory } from "../own.ts";
import { type Home, madeUpHome } from "./fakes.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let home: Home;
let t: TestServer;
beforeEach(async () => {
	home = await madeUpHome();
	t = await testServer({ plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await t?.close(context);
	} finally {
		await home.close();
	}
});

async function as<T>(
	who: PagePerson,
	use: (memory: Reference<typeof OwnMemory>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await t.client(who, context);
	try {
		return await client.root(async (ctx) => use(await ctx.get(OwnMemory, {}), ctx), context);
	} finally {
		await client.close(context);
	}
}

it("shows the owner his notes, follows Obsidian, and says what a message would get", async () => {
	const owner = await machineOwner(t, context);
	await as(owner, async (memory, ctx) => {
		const notes = await until(memory.notes, (all) => all.length > 0, within("the notes", ctx));
		assert.deepEqual(
			notes.map(({ title, kind, limit, lines }) => [title, kind, limit, lines.length]),
			[
				["About me", "about", 3_000, 2],
				["People and things", "other", 0, 2],
				["Bakery", "project", 2_500, 3],
			],
		);
		assert.equal(memory.vault.value, "vault");
		const found = await memory.tryOut({ text: "Who repairs the espresso machine?", note: "" }, ctx);
		assert.deepEqual(found, {
			lines: [
				{
					file: "People and things.md",
					head: "## People",
					text: "**Peter** (person): repairs the espresso machine. (you, 2026-11-12)",
				},
			],
			why: "",
		});
		assert.deepEqual(await memory.tryOut({ text: "go on", note: "" }, ctx), { lines: [], why: "" });
		home.jev = 500;
		assert.notEqual((await memory.tryOut({ text: "Who repairs the espresso machine?", note: "" }, ctx)).why, "");
		home.write("vault/Memory/About me.md", "- Sam moved. (you, 2026-12-22)\n");
		await until(
			memory.notes,
			(all) => all.some(({ lines }) => lines.some(({ text }) => text.startsWith("Sam moved"))),
			within("the change", ctx),
		);
	});
});

it("gives nothing to anyone else, whatever role they have", async () => {
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const ann = await person(t, { name: "Ann", in: [pi], role: "admin" }, context);
	await assert.rejects(
		as(ann, async (memory, ctx) => memory.tryOut({ text: "Who repairs it?", note: "" }, ctx)),
		(error) => isChordError(error, "forbidden"),
	);
});
