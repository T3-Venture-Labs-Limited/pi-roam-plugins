// Chats nobody opens: handed over from the past when the plugin comes, once, and again only when something happened.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { ALIVE, AT_ONCE, CatchUp } from "../catch-up.ts";
import { eachOf } from "../run.ts";
import { RunsStore } from "../store.ts";
import { type Fakes, fakes } from "./fakes.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let f: Fakes;
let t: TestServer | undefined;
beforeEach(async () => {
	f = await fakes();
});
afterEach(async () => {
	await t?.close(context);
	t = undefined;
	await f.close();
});

/** Starts a Pi without the plugin; `restart` adds it, as installing does, and `restart(false)` takes it away again. */
const start = async (idleMs?: number) => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], ...(idleMs === undefined ? {} : { idleMs }) }, context);
};
const restart = async (withPlugin = true) => {
	const plugins = join(t!.dataDir, "plugins");
	await mkdir(plugins, { recursive: true });
	await rm(join(plugins, "langfuse"), { force: true });
	if (withPlugin) await symlink(ROOT, join(plugins, "langfuse"));
	t = await t!.restart(context);
};
const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t!.host.root(fn, context);
const rows = () =>
	asServer(async (ctx) => (await ctx.get(RunsStore, {})).between({ from: 0 as EpochMs, to: 9e15 as EpochMs }, ctx));
async function eventually<T>(what: string, fn: () => Promise<T | undefined | false>): Promise<T> {
	const end = Date.now() + 40_000;
	for (;;) {
		const got = await fn();
		if (got !== undefined && got !== false) return got;
		if (Date.now() > end) throw new Error(`never: ${what}`);
		await delay(50);
	}
}

/** A chat named `name` in which the agent answered each of `texts`. */
async function chat(name: string, ...texts: string[]): Promise<SessionId> {
	const by = await owner(t!, context);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t!, { workspace: pi, by, script: [`Answer in ${name}.`], name }, context);
	const session = await asServer(async (ctx) =>
		sessionOf(
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{
						workspace: pi,
						name,
						input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by: { kind: "person", person: by.person },
					},
					ctx,
				)
			).workspace,
		),
	);
	for (const [i, text] of texts.entries()) await send(session, text, `${name}-${i}`);
	return session;
}

/** Sends `text` and waits until the chat is idle again. */
const send = (session: SessionId, text: string, requestId: string) =>
	asServer(async (ctx) => {
		const by = await owner(t!, context);
		const control = await ctx.get(SessionControl, { session });
		await control.send(
			{ text, author: { kind: "person", person: by.person, name: "Sam" }, requestId, whenBusy: "followUp" },
			ctx,
		);
		await delay(1_500);
	});

it("brings the runs from before it came, once, and names archived chats as left out", async () => {
	await start();
	const tea = await chat("Tea", "One", "Two");
	await chat("Coffee", "Three");
	const gone = await chat("Old", "Four");
	await asServer(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		const client = await t!.client(await owner(t!, context), context);
		try {
			await client.root(async (own) => {
				const held = await own.get(Workspace, { workspace: pi });
				const move = withTicks(held, "move");
				await move!.archiveWorkspace({ workspace: gone as never, archived: true }, own);
			}, context);
		} finally {
			await client.close(context);
		}
	});
	await restart();
	const all = await eventually("three runs", async () => {
		const now = await rows();
		return now.length === 3 && now;
	});
	assert.ok(all.every(({ imported, waitMs }) => imported && waitMs === null));
	assert.deepEqual([...new Set(all.map(({ chat: name }) => name))].sort(), ["Coffee", "Tea"]);
	assert.equal(all.filter(({ session }) => session === tea).length, 2);
	await asServer(async (ctx) => {
		const catchUp = await ctx.get(CatchUp, {});
		await until(catchUp.progress, ({ running, archived }) => !running && archived === 1, within("the end", ctx));
	});
	await eventually("all in Langfuse", async () => f.named("run").length === 3);
	const cost = all.reduce((sum, run) => sum + run.cost + run.upkeep, 0);
	assert.ok(cost >= 0);

	// Again: nothing is there twice, and no chat is opened that did nothing.
	await restart();
	await delay(2_500);
	assert.equal((await rows()).length, 3);
	assert.ok([...f.brought.values()].every((times) => times === 1));
});

it("brings a run whose chat stopped before it was handed over, though nobody opens the chat", async () => {
	await start();
	const tea = await chat("Tea", "One");
	await restart();
	await eventually("the first run", async () => (await rows()).length === 1);
	await asServer(async (ctx) => {
		const catchUp = await ctx.get(CatchUp, {});
		await until(catchUp.progress, ({ running }) => !running, within("the end", ctx));
	});
	// Meanwhile nothing hands over: the chat's worker ends with its last run still its own.
	await restart(false);
	await send(tea, "Two", "Tea-late");
	await restart();
	const all = await eventually("the late run", async () => {
		const now = await rows();
		return now.length === 2 && now;
	});
	assert.ok(all.every(({ session }) => session === tea));
	await eventually("both in Langfuse", async () => f.named("run").length === 2);
	assert.ok([...f.brought.values()].every((times) => times === 1));
});

it("goes on with the import after a restart halfway", async () => {
	await start();
	for (const name of ["Tea", "Coffee", "Milk", "Water"]) await chat(name, "One");
	await restart();
	await eventually("the first run", async () => (await rows()).length > 0);
	await restart();
	await eventually("all four", async () => (await rows()).length === 4);
	await eventually("all in Langfuse", async () => f.named("run").length === 4);
	assert.equal(new Set((await rows()).map(({ trace }) => trace)).size, 4);
	// A stop between sending and knowing it was taken sends a piece again: with the same id and time it is one in Langfuse.
});

/** How many chats' workers there are now: each is a process this one started. */
const workers = () =>
	execFileSync("ps", ["-eo", "ppid=,args="], { encoding: "utf8" })
		.split("\n")
		.filter((line) => line.trim().startsWith(`${process.pid} `) && /worker/.test(line)).length;

it("keeps few chats' workers there at once, however long each stays", async () => {
	await start(6_000);
	for (let i = 0; i < ALIVE + 2; i++) await chat(`Chat ${i}`, "One");
	await restart();
	let most = 0;
	await eventually("all", async () => {
		most = Math.max(most, workers());
		return (await rows()).length === ALIVE + 2;
	});
	assert.ok(most > 0 && most <= ALIVE, `${most}`);
});

it("opens two chats at a time", async () => {
	let open = 0;
	let most = 0;
	const done: number[] = [];
	await eachOf([1, 2, 3, 4, 5], AT_ONCE, async (chat) => {
		open += 1;
		most = Math.max(most, open);
		await delay(5);
		open -= 1;
		if (chat === 2) throw new Error("this one can't be opened");
		done.push(chat);
	});
	assert.equal(most, 2);
	assert.deepEqual(done, [1, 3, 4, 5]);
});
