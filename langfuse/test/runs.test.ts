import assert from "node:assert/strict";
import { test } from "node:test";
import { answerOf, runsOf } from "../runs.ts";
import { chat, notice, replies, result, says, shortened, system } from "./entries.ts";

const shape = (runs: ReturnType<typeof runsOf>) =>
	runs.map(({ start, steps, ending }) => [start.by, start.text, steps.map(({ kind }) => kind).join(" "), ending]);

test("a run goes from a message to the answer", () => {
	const c = chat();
	says(c, "How many teapots are there?");
	system(c);
	replies(c, "I look.", { calls: [{ id: "1" }] });
	result(c, "1", "14 teapots");
	replies(c, "There are 14.");
	says(c, "Thanks");
	replies(c, "You're welcome.");
	const runs = runsOf(c.entries, true);
	assert.deepEqual(shape(runs), [
		["person", "How many teapots are there?", "reply result reply", "answered"],
		["person", "Thanks", "reply", "answered"],
	]);
	assert.equal(answerOf(runs[0]!)?.text, "There are 14.");
	assert.equal(runs[0]!.last, 5);
});

test("a message while the agent works belongs to that run", () => {
	const c = chat();
	says(c, "Count the teapots");
	replies(c, "", { calls: [{ id: "1" }] });
	result(c, "1", "14");
	says(c, "The cups too");
	replies(c, "14 teapots and 20 cups.");
	assert.deepEqual(shape(runsOf(c.entries, true)), [
		["person", "Count the teapots", "reply result said reply", "answered"],
	]);
});

test("the last run is open while the agent works", () => {
	const c = chat();
	says(c, "Count the teapots");
	replies(c, "", { calls: [{ id: "1" }] });
	assert.equal(runsOf(c.entries, false)[0]!.ending, "open");
	assert.equal(runsOf(c.entries, true)[0]!.ending, "stopped");
});

test("an answer is there before the run is over: it stays open until the agent is idle", () => {
	const c = chat();
	says(c, "Hi");
	replies(c, "Hello.");
	assert.equal(runsOf(c.entries, false)[0]!.ending, "open");
	assert.equal(runsOf(c.entries, true)[0]!.ending, "answered");
});

test("stopped while it wrote, stopped in a tool, and failed", () => {
	const c = chat();
	says(c, "One");
	replies(c, "There a", { stop: "aborted" });
	says(c, "Two");
	replies(c, "", { calls: [{ id: "1" }] });
	result(c, "1", "", { isError: true, code: "aborted" });
	says(c, "Three");
	replies(c, "", { stop: "error" });
	replies(c, "", { stop: "error" });
	says(c, "Four");
	replies(c, "", { stop: "error" });
	replies(c, "Done after all.");
	assert.deepEqual(
		runsOf(c.entries, true).map(({ ending, steps }) => [ending, steps.length]),
		[
			["stopped", 1],
			["stopped", 2],
			["failed", 2],
			["answered", 2],
		],
	);
});

test("who started it: a helper's report, another agent, an automation", () => {
	const c = chat();
	for (const [kind, more] of [
		["subagent", { conversation: "7" }],
		["conversation", { conversation: "1", main: true }],
		["agent", { session: "s2" }],
		["plugin", { plugin: "superdao.automations" }],
	] as const) {
		says(c, "go", { kind, ...more });
		replies(c, "done");
	}
	assert.deepEqual(
		runsOf(c.entries, true).map(({ start }) => [start.by, start.who]),
		[
			["helper", "7"],
			["agent", "1"],
			["agent", "s2"],
			["plugin", "superdao.automations"],
		],
	);
});

test("a shortened chat and a notice don't end a run or start one", () => {
	const c = chat();
	says(c, "Long work");
	replies(c, "", { calls: [{ id: "1" }] });
	result(c, "1", "ok");
	shortened(c);
	notice(c);
	replies(c, "Done.");
	notice(c);
	assert.deepEqual(shape(runsOf(c.entries, true)), [["person", "Long work", "reply result note reply", "answered"]]);
});
