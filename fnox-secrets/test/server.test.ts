// The owner's object and the agents' on a real server, over the tests' own fnox: the owner alone gets in, agents get
// names, and no value stays anywhere in the Pi's data or logs.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { PluginSecrets } from "../contract.server.ts";
import { AgentSecrets, OwnSecrets } from "../own.ts";
import { inEnvironment, type Scratch, scratch } from "./scratch.ts";
import { tracesOf } from "./traces.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let s: Scratch;
let restore: () => void;
let t: TestServer;
let owner: PagePerson;
before(async () => {
	s = await scratch();
	restore = inEnvironment(s.env);
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
});
after(async () => {
	await t?.close(context);
	restore();
	await s.close();
});

async function as<T>(
	who: PagePerson,
	use: (secrets: Reference<typeof OwnSecrets>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await t.client(who, context);
	try {
		return await client.root(async (ctx) => use(await ctx.get(OwnSecrets, {}), ctx), context);
	} finally {
		await client.close(context);
	}
}

it("lets the owner save, see, change and delete", async () => {
	await as(owner, async (secrets, ctx) => {
		assert.deepEqual(await secrets.list({}, ctx), []);
		const demo = { name: "DEMO_KEY", value: "demo value", description: "for the demo", replace: false };
		assert.equal(await secrets.save(demo, ctx), "saved");
		assert.equal(await secrets.save({ ...demo, value: "another" }, ctx), "exists");
		assert.deepEqual(await secrets.read({ name: "DEMO_KEY" }, ctx), { value: "demo value" });
		await secrets.describe({ name: "DEMO_KEY", description: "changed" }, ctx);
		assert.deepEqual(await secrets.list({}, ctx), [{ name: "DEMO_KEY", description: "changed" }]);
		await secrets.remove({ name: "DEMO_KEY" }, ctx);
		assert.deepEqual(await secrets.list({}, ctx), []);
	});
});

it("refuses a name or a value that isn't one", async () => {
	await as(owner, async (secrets, ctx) => {
		const good = { name: "GOOD", value: "x", description: "", replace: false };
		for (const wrong of [
			{ name: "bad name" },
			{ name: "1ST" },
			{ name: "--config" },
			{ value: "" },
			{ value: " \n " },
		])
			await assert.rejects(secrets.save({ ...good, ...wrong }, ctx), JSON.stringify(wrong));
		assert.deepEqual(await secrets.list({}, ctx), []);
	});
});

it("lets nobody else in: a person, an admin of Pi, the agents' object", async () => {
	const bob = await person(t, { name: "Bob" }, context);
	await assert.rejects(as(bob, (secrets, ctx) => secrets.list({}, ctx)));
	await assert.rejects(as(bob, (secrets, ctx) => secrets.read({ name: "DEMO_KEY" }, ctx)));
	for (const who of [bob, owner]) {
		const client = await t.client(who, context);
		await assert.rejects(client.root(async (ctx) => (await ctx.get(AgentSecrets, {})).look({}, ctx), context));
		await client.close(context);
	}
});

it("gives other plugins' server code names and one value, tells of a change, and lets no page in", async () => {
	await t.host.root(async (ctx) => {
		const secrets = await ctx.get(PluginSecrets, {});
		const before = await until(secrets.revision, () => true, ctx);
		assert.deepEqual(await secrets.names({}, ctx), []);
		await as(owner, (own, own_ctx) =>
			own.save({ name: "FOR_PLUGINS", value: "a value", description: "", replace: false }, own_ctx),
		);
		assert.deepEqual(await secrets.names({}, ctx), ["FOR_PLUGINS"]);
		assert.deepEqual(await secrets.read({ name: "FOR_PLUGINS" }, ctx), { value: "a value" });
		await as(owner, (own, own_ctx) => own.remove({ name: "FOR_PLUGINS" }, own_ctx));
		await assert.rejects(secrets.read({ name: "FOR_PLUGINS" }, ctx), /there is no FOR_PLUGINS/);
		await until(secrets.revision, (now) => now === before + 2, ctx);
	}, context);
	// Nothing serves it to a page: the owner's own waits for an answer in vain.
	const client = await t.client(owner, context);
	const asked = client
		.root(async (ctx) => (await ctx.get(PluginSecrets, {})).names({}, ctx), context)
		.then(
			() => "answered",
			() => "refused",
		);
	assert.notEqual(await Promise.race([asked, new Promise((go) => setTimeout(go, 1500, "nothing"))]), "answered");
	await client.close(context);
});

it("keeps no value in the Pi's data, its logs or its errors", async () => {
	const value = "canary-7f3a9e51-never-kept";
	const second = "canary-replaced-18c4d2-never-kept";
	await as(owner, async (secrets, ctx) => {
		const save = { name: "CANARY", description: "a bird", replace: false };
		await secrets.save({ ...save, value }, ctx);
		await secrets.save({ ...save, value: second, replace: true }, ctx);
		assert.equal((await secrets.read({ name: "CANARY" }, ctx)).value, second);
		// A refused call and a failing one, as those are what logs tell of.
		await assert.rejects(secrets.save({ ...save, name: "not a name", value }, ctx));
		const noKey = inEnvironment({ FNOX_AGE_KEY_FILE: join(s.base, "none.txt") });
		await assert.rejects(secrets.read({ name: "CANARY" }, ctx), /can't decrypt/);
		noKey();
	});
	const folders = await t.host.root(async () => {
		const { dataDir, stateDir } = (await t.host.registry(ServerRuntime, context)).value;
		return [dataDir, stateDir];
	}, context);
	// The search itself works: a file with the value in it is found.
	await writeFile(join(s.folder, "..", "proof"), Buffer.from(`xx${value}`).toString("base64"));
	assert.equal((await tracesOf(value, s.base)).length, 1);
	for (const folder of folders)
		for (const word of [value, second]) assert.deepEqual(await tracesOf(word, folder), [], folder);
	assert.doesNotMatch(JSON.stringify(t.errors), /canary/);
	assert.doesNotMatch(await s.text(), /canary-/);
});
