// Asking Jev: what leaves the laptop, the key, the pause after failures, and how a chat goes on without an answer.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { Jev, JevError, type Question } from "../jev.ts";
import { pick } from "../picking.ts";
import { type Home, madeUpHome } from "./fakes.ts";

let home: Home;
beforeEach(async () => {
	home = await madeUpHome();
});
afterEach(() => home.close());

const soon = () => AbortSignal.timeout(2_000);
const question = new Map<string, Question>([["n0", { ask: "Is n0 needed?", yes: "Yes.", no: "No." }]]);
const ask = (jev: Jev) => jev.ask({ message: "about flour", notes: { n0: "flour" } }, question, soon());

it("sends masked text to TypeSafe alone, with storage refused, and the key only as a header", async () => {
	const answers = await new Jev().ask(
		{ message: "flour, and the password is teapot", notes: { n0: "Mail jane@example.com about flour" } },
		question,
		soon(),
	);
	assert.equal(answers.get("n0"), 0.9);
	const [sent] = home.asked;
	assert.equal(sent!.key, "Bearer a-made-up-key");
	assert.ok(!/teapot|jane@example|a-made-up-key/.test(sent!.body));
	assert.deepEqual(JSON.parse(sent!.body).provider, {
		only: ["typesafe"],
		allow_fallbacks: false,
		data_collection: "deny",
		zdr: true,
	});
});

it("picks at most six lines, the surest, and none that don't fit", async () => {
	const lines = Array.from({ length: 230 }, (_each, index) =>
		index % 20 === 0 ? `flour ${index}` : `water ${index}`,
	);
	const picked = await pick(new Jev(), { text: "How much flour is left?", before: "" }, lines, soon());
	assert.equal(picked.length, 6);
	assert.ok(picked.every((line) => line.startsWith("flour")));
	assert.equal(home.asked.length, 3);
});

it("says in plain words why it can't, and pauses after three failures", async () => {
	const jev = new Jev();
	home.jev = 500;
	for (let time = 0; time < 3; time++) await assert.rejects(ask(jev), JevError);
	assert.equal(jev.paused, true);
	assert.match(jev.trouble, /an error \(500\)/);
	home.jev = "usual";
	await assert.rejects(ask(jev), JevError);
	assert.equal(home.asked.length, 3);
	home.jev = 402;
	await assert.rejects(ask(new Jev()), /no credit left/);
	home.jev = "slow";
	await assert.rejects(
		new Jev().ask({ message: "m", notes: { n0: "x" } }, question, AbortSignal.timeout(200)),
		/took too long/,
	);
});

it("counts questions side by side as one failure", async () => {
	const jev = new Jev();
	home.jev = 500;
	const lines = Array.from({ length: 350 }, (_each, index) => `water ${index}`);
	await assert.rejects(pick(jev, { text: "How much flour is left?", before: "" }, lines, soon()), JevError);
	await new Promise((done) => setTimeout(done, 100));
	assert.equal(home.asked.length, 4);
	assert.equal(jev.paused, false);
});

it("masks before it cuts", async () => {
	const text = `${"flour ".repeat(497)}password is teapot and more`;
	await pick(new Jev(), { text, before: "" }, ["flour"], soon());
	assert.ok(!/teap/.test(home.asked[0]!.body));
});

it("says when there is no key", async () => {
	await home.close();
	home = await madeUpHome({ key: "" });
	await assert.rejects(ask(new Jev()), /no OPENROUTER_API_KEY in Secrets/);
	assert.equal(home.asked.length, 0);
});
