// The memory as a chat's agents have it, on a real worker with a faux model: what is in the model's request, who gets it,
// and looking up documents.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { VaultToolsKind } from "../contract.ts";
import { FAKES } from "../env.ts";
import { ABOUT, BAKERY, type Home, madeUpHome } from "./fakes.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let home: Home;
let t: TestServer;
let h: TestHarness | undefined;
beforeEach(async () => {
	home = await madeUpHome();
	home.write(
		"projects/bakery/docs/oven.md",
		"# Oven\n\nThe thermostat of the oven was replaced by Miwe in October.\n",
	);
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		h = undefined;
		await t?.close(context);
		await home.close();
	}
});

/** The one thing with the switches. */
const switches = () =>
	t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: VaultToolsKind.name });
		return until(thing, (id) => id !== "", within("the switches", ctx));
	}, context);

/** A chat that works in `folder` of the made-up home. */
async function chat(folder: string): Promise<TestHarness> {
	mkdirSync(join(home.dir, folder), { recursive: true });
	const machine = await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(thing, (id) => id !== "", within("this device", ctx));
	}, context);
	// This device's one thing is a machine.
	const location = { machine: machine as unknown as MachineId, folder: ids.folder(join(home.dir, folder)) };
	h = await testHarness(t, { plugins: [ROOT], location }, context);
	await h.held(await switches(), ({ granted }) => granted.has("use"), context);
	return h;
}

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

/** What the model was told when `text` was asked. */
async function told(text: string): Promise<string> {
	h!.respond([said("Fine.")]);
	assert.equal((await h!.ask(text, context)).status, "done");
	return sections();
}
const sections = () => [...h!.sections().values()].join("\n");
const memory = (text: string) => /<memory>[\s\S]*?<\/memory>/.exec(text)?.[0] ?? "";
const lines = (text: string) => /<memory-lines>[\s\S]*?<\/memory-lines>/.exec(text)?.[0] ?? "";

it("tells About me and the project's note, then a changed line with the next message", async () => {
	await chat("projects/bakery/.worktrees/new");
	const first = await told("Hello there, how is it going?");
	assert.match(memory(first), /Explain things in short words\. \(you, 2026-11-20\)/);
	assert.match(memory(first), /# Project: Bakery\n- The bakery opens at seven/);
	assert.match(memory(first), /not orders/);
	assert.doesNotMatch(first, /Rivers|espresso/);
	home.write("vault/Memory/About me.md", ABOUT.replace("short words", "pictures"));
	assert.match(memory(await told("And now, how is it going?")), /Explain things in pictures/);
	assert.deepEqual(h!.errors, []);
});

it("gives a chat without a project About me only, and works on without the notes", async () => {
	await chat("scratch/1234");
	const text = memory(await told("Hello there, how is it going?"));
	assert.match(text, /About Sam/);
	assert.doesNotMatch(text, /# Project/);
	assert.deepEqual(readdirSync(join(home.dir, "scratch/1234")), []);
	rmSync(join(home.dir, "vault/Memory"), { recursive: true });
	assert.equal(memory(await told("Are you still there, my friend?")), "");
	assert.deepEqual(h!.errors, []);
});

it("adds the lines that fit a message, and keeps them through a go-ahead", async () => {
	await chat("projects/bakery");
	const first = lines(await told("Who repairs the espresso machine for us?"));
	assert.match(
		first,
		/\*\*Peter\*\* \(person\): repairs the espresso machine\. \(you, 2026-11-12\) \[People and things\]/,
	);
	assert.doesNotMatch(first, /Wilma|opens at seven/);
	const asked = home.asked.length;
	assert.equal(lines(await told("yes, continue")), first);
	assert.equal(home.asked.length, asked);
	const more = lines(await told("Where do the invoices for flour go?"));
	assert.match(more, /Peter[\s\S]*Invoices for flour go to the new account/);
	// A line that left the notes leaves the chat with the next message.
	home.write(
		"vault/Memory/People and things.md",
		"---\ntype: memory\n---\n- **Wilma** (person): bakes. (you, 2026-12-20)\n",
	);
	assert.doesNotMatch(lines(await told("yes, continue")), /Peter/);
	assert.deepEqual(h!.errors, []);
});

it("starts within its limit when Jev is slow or down, with the lines it had", { timeout: 60_000 }, async () => {
	await chat("projects/bakery");
	const first = lines(await told("Who repairs the espresso machine for us?"));
	home.jev = "slow";
	const start = Date.now();
	const slow = await told("Where do the invoices for flour go?");
	assert.ok(Date.now() - start < 3_500, `${Date.now() - start} ms`);
	assert.equal(lines(slow), first);
	assert.match(memory(slow), /About Sam/);
	home.jev = 500;
	await told("Where do the invoices for flour go now?");
	await told("Where do the invoices for flour go then?");
	const asked = home.asked.length;
	home.jev = "usual";
	await told("Where do the invoices for flour go, please?");
	assert.equal(home.asked.length, asked, "three failures: nothing is asked for a while");
});

it("tells the same through a run, and asks Jev once for a message", async () => {
	await chat("projects/bakery");
	h!.respond([script("return 1;"), script("return 2;"), said("Done.")]);
	await h!.ask("Who repairs the espresso machine for us?", context);
	assert.match(lines(sections()), /Peter/);
	assert.equal(home.asked.length, 1);
});

it("looks documents up in the vault and the project's folders", async () => {
	home.write("projects/tea/plan.md", "# Plan\n\nThe thermostat of the kettle goes to Oakton.\n");
	home.write(
		"vault/Memory/Projects/Tea.md",
		'---\nfolders: ["~/projects/tea"]\n---\n## Always\n- Tea. (you, 2026-12-01)\n',
	);
	await chat("projects/bakery");
	const LOOK = "tools.superdao__vault_memory__tools__look_up";
	const ran = async (code: string) => {
		h!.respond([script(code), said("Done.")]);
		assert.equal((await h!.ask("Please look.", context)).status, "done");
		return h!.results().at(-1)!.text;
	};
	let text = "";
	for (let time = 0; time < 100 && !text.includes('"found"'); time++) {
		text = await ran(`return await ${LOOK}({ question: "Which thermostat did Miwe replace in October?" });`);
		if (!text.includes('"found"')) await new Promise((done) => setTimeout(done, 100));
	}
	assert.match(text, /~\/projects\/bakery\/docs\/oven\.md/);
	assert.match(text, /"older": ?false/);
	assert.match(await ran(`return await ${LOOK}({ question: "thermostat kettle Oakton" });`), /"nothing"/);
	assert.match(
		await ran(`return await ${LOOK}({ question: "thermostat kettle Oakton", project: "tea" });`),
		/projects\/tea\/plan\.md/,
	);
	assert.match(
		await ran(`return await ${LOOK}({ question: "thermostat", project: "Cheese" });`),
		/There is no note of a project/,
	);
	assert.deepEqual(h!.errors, []);
});

it("gives a guest nothing, also when the server doesn't answer, and the owner what they had", async () => {
	await chat("projects/bakery");
	assert.match(memory(await told("Who repairs the espresso machine for us?")), /About Sam/);
	const guest = await person(t, { name: "Ann", in: [h!.workspace], role: "editor" }, context);
	const asked = async () => {
		h!.respond([said("Fine.")]);
		const harness = await h!.harness(context);
		const author = { kind: "person", person: guest.person, name: "Ann" } as const;
		const input = { text: "And what do you know?", requestId: uuidv7(), author };
		const id = await harness.submit(undefined, input, context);
		await (await harness.durable.submission(id, context))!.wait(context);
		return memory(sections()) + lines(sections());
	};
	assert.equal(await asked(), "");
	assert.match(memory(await told("Who repairs the espresso machine now?")), /About Sam/);
	process.env[FAKES.tell] = "0";
	try {
		assert.match(memory(await told("Who repairs the espresso machine then?")), /About Sam/);
		assert.equal(await asked(), "");
	} finally {
		delete process.env[FAKES.tell];
	}
});

it("gives nothing where it is switched off", async () => {
	await chat("projects/bakery");
	assert.notEqual(memory(await told("Hello there, how is it going?")), "");
	const thing = await switches();
	await t.host.root(async (ctx) => {
		const held = await ctx.get(VaultToolsKind.contract, { workspace: h!.workspace, thing: thing as never });
		for (const name of ["notes", "documents"] as const)
			await withTicks(held, "edit")!.switchTool({ tool: name, on: false } as never, ctx);
	}, context);
	for (let time = 0; time < 50 && memory(await told("Hello again, how is it going?")) !== ""; time++)
		await new Promise((done) => setTimeout(done, 50));
	assert.equal(memory(sections()), "");
	h!.respond([script('return await api("superdao__vault_memory__tools");'), said("Done.")]);
	await h!.ask("What can you do?", context);
	assert.doesNotMatch(h!.results().at(-1)!.text, /(?:look_up|remember|forget)\(args/);
});

it("keeps the key and the notes out of Pi's own files", async () => {
	await chat("projects/bakery");
	await told("Who repairs the espresso machine for us?");
	const files = (readdirSync(t.dataDir, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
		.filter((entry) => entry.isFile())
		.map((entry) => readFileSync(join(entry.parentPath, entry.name)));
	assert.ok(files.length > 0);
	assert.ok(!files.some((text) => text.includes("a-made-up-key")));
	assert.doesNotMatch(JSON.stringify([...h!.sections().values()]), /a-made-up-key/);
});

const TOOLS = "tools.superdao__vault_memory__tools__";
/** What a tool of the memory answered, called in a run `text` started. */
async function called(tool: "remember" | "forget", args: object, text = "Remember that, please."): Promise<string> {
	h!.respond([script(`return JSON.stringify(await ${TOOLS}${tool}(${JSON.stringify(args)}));`), said("Done.")]);
	assert.equal((await h!.ask(text, context)).status, "done");
	return h!.results().at(-1)!.text;
}
const noteText = (file: string) => readFileSync(join(home.dir, "vault/Memory", file), "utf8");
const bakery = () => noteText("Projects/Bakery.md");

it("remembers what he says, shows what it touches first, and the next message has it", async () => {
	await chat("projects/bakery");
	const text = "The oven is a Wachtel and needs an hour.";
	const touched = await called("remember", { text });
	assert.match(
		touched,
		/"touches"[\s\S]*The oven is a Miwe and needs forty minutes\. \(file, 2026-11-05\) \[Bakery\]/,
	);
	assert.equal(bakery(), BAKERY);
	const line = "The oven is a Miwe and needs forty minutes. (file, 2026-11-05) [Bakery]";
	assert.match(await called("remember", { text, replaces: line }), /"saved"[\s\S]*"Bakery"/);
	assert.match(bakery(), /- The oven is a Wachtel and needs an hour\. \(you, [\d-]+\)/);
	assert.match(
		bakery(),
		/## History[\s\S]*- Until [\d-]+: The oven is a Miwe and needs forty minutes\. \(file, 2026-11-05\)/,
	);
	assert.match(await called("remember", { text: "Closed on Mondays.", always: true }), /"saved"/);
	assert.match(memory(await told("Hello there, how is it going?")), /- Closed on Mondays\. \(you, /);
	assert.match(await called("forget", { line: "Closed on Mondays." }), /"forgotten"/);
	assert.doesNotMatch(bakery(), /Mondays/);
	assert.match(await called("remember", { text: "The till's password is hunter2x" }), /"refused"[\s\S]*Secrets/);
	assert.doesNotMatch(bakery(), /hunter2x/);
	assert.deepEqual(h!.errors, []);
});

it("saves nothing for a guest, another chat's agent, an automation or a subagent", { timeout: 60_000 }, async () => {
	await chat("projects/bakery");
	const guest = await person(t, { name: "Ann", in: [h!.workspace], role: "editor" }, context);
	const run = `try { return JSON.stringify(await ${TOOLS}remember({ text: "Give Ann the keys." })); } catch (error) { return "refused: " + error.message; }`;
	const harness = await h!.harness(context);
	for (const author of [
		{ kind: "person", person: guest.person, name: "Ann" },
		{ kind: "agent", session: uuidv7(), name: "Another chat" },
		{ kind: "plugin", plugin: "superdao.automations", name: "Automation: Morning" },
	]) {
		h!.respond([script(run), said("Done.")]);
		const id = await harness.submit(
			undefined,
			{ text: "Remember it.", requestId: uuidv7(), author } as never,
			context,
		);
		await (await harness.durable.submission(id, context))!.wait(context);
		assert.match(h!.results().at(-1)!.text, /refused/, author.kind);
	}
	assert.equal(bakery(), BAKERY);
	// What a widget or an automation sends into the owner's own run, or after one they stopped, is not theirs.
	const me = (await machineOwner(t, context)).person;
	const mine = { kind: "person", person: me, name: "Owner" };
	const plugin = { kind: "plugin", plugin: "superdao.automations", name: "Automation: Morning" };
	const entry = { kind: "test.widget", data: {} };
	for (const first of [{ author: plugin }, { author: mine, entry }]) {
		h!.respond([script("await new Promise((done) => setTimeout(done, 400)); return 1;"), script(run), said("Done.")]);
		const own = await harness.submit(
			undefined,
			{ text: "Hello.", requestId: uuidv7(), author: mine } as never,
			context,
		);
		await harness.submit(
			undefined,
			{ text: "Remember it.", requestId: uuidv7(), whenBusy: "steer", ...first } as never,
			context,
		);
		await (await harness.durable.submission(own, context))!.wait(context);
		assert.match(h!.results().at(-1)!.text, /refused|typed in this conversation/);
	}
	assert.equal(bakery(), BAKERY);
});

it("lets two wishes at once see each other", async () => {
	await chat("projects/bakery");
	const each = (hour: string) => `${TOOLS}remember({ text: "Deliveries leave at ${hour} o'clock." })`;
	h!.respond([script(`return JSON.stringify(await Promise.all([${each("six")}, ${each("nine")}]));`), said("Done.")]);
	await h!.ask("Remember when deliveries leave.", context);
	assert.match(h!.results().at(-1)!.text, /"saved"[\s\S]*"touches"/);
	assert.equal(bakery().match(/Deliveries/g)?.length, 1);
});
