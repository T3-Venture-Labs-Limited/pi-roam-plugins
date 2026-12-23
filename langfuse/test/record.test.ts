import assert from "node:assert/strict";
import { test } from "node:test";
import { figuresOf } from "../figures.ts";
import { type About, recordOf, replyTo, SPAN_MAX, type Span } from "../record.ts";
import { type Run, runsOf } from "../runs.ts";
import { type Chat, chat, replies, result, says } from "./entries.ts";

const ABOUT: About = {
	session: "s1",
	conversation: "1",
	chat: "Tea",
	project: "Shop",
	parent: "",
	imported: false,
	upkeep: 0,
};
const only = (c: Chat): Run => runsOf(c.entries, true).at(-1)!;
const read = (span: Span | undefined, key: string): unknown => {
	const value = span?.attributes.find((each) => each.key === key)?.value;
	return value === undefined
		? undefined
		: "stringValue" in value
			? value.stringValue
			: value.arrayValue.values.map((v) => v.stringValue);
};
const named = (spans: readonly Span[], name: string) => spans.find((span) => span.name === name);

function work(): Chat {
	const c = chat();
	says(c, "Count the teapots, my password is hunter22");
	replies(c, "I look.", { calls: [{ id: "1", arguments: { command: "ls pots" } }], cost: 0.02 });
	result(c, "1", "14 pots, token=zz11yy22xx33");
	replies(c, "There are 14.\n\nStatus: done", { cost: 0.03, model: "claude-sonnet-5-6" });
	return c;
}

test("a run's record: root, conversation, replies with numbers only, tools", async () => {
	const { trace, spans, figures } = await recordOf(only(work()), ABOUT);
	assert.match(trace, /^[0-9a-f]{32}$/);
	assert.deepEqual(
		spans.map(({ name }) => name),
		["run", "claude-opus-5-6", "bash", "claude-sonnet-5-6", "conversation", "short"],
	);
	const root = named(spans, "run")!;
	assert.equal(root.parentSpanId, undefined);
	assert.ok(spans.slice(1).every(({ parentSpanId }) => parentSpanId === root.spanId));
	assert.equal(new Set(spans.map(({ spanId }) => spanId)).size, spans.length);
	assert.equal(read(root, "langfuse.observation.output"), "There are 14.\n\nStatus: done");
	assert.deepEqual(read(root, "langfuse.trace.tags"), [
		"by:owner",
		"project:Shop",
		"model:claude-opus-5-6",
		"model:claude-sonnet-5-6",
	]);
	const reply = named(spans, "claude-opus-5-6");
	assert.equal(read(reply, "langfuse.observation.input"), undefined);
	assert.equal(read(reply, "langfuse.observation.cost_details"), '{"total":0.02}');
	const talk = JSON.parse(read(named(spans, "conversation"), "langfuse.observation.output") as string);
	assert.deepEqual(
		talk.map(({ role }: { role: string }) => role),
		["assistant", "tool", "assistant"],
	);
	assert.equal(read(named(spans, "conversation"), "langfuse.observation.cost_details"), undefined);
	assert.equal(figures.cost, 0.05);
	assert.equal(figures.saysDone, true);
});

test("no secret is in it, in either strength", async () => {
	const { spans } = await recordOf(only(work()), ABOUT);
	const all = JSON.stringify(spans);
	assert.ok(!all.includes("hunter22"));
	assert.ok(!all.includes("zz11yy22xx33"));
	assert.ok(!JSON.stringify(replyTo(only(work()), "no, the password is hunter22")).includes("hunter22"));
});

test("the same run always has the same ids", async () => {
	const ids = async () => (await recordOf(only(work()), ABOUT)).spans.map(({ spanId }) => spanId);
	assert.deepEqual(await ids(), await ids());
	const other = await recordOf(only(work()), { ...ABOUT, session: "s2" });
	assert.notDeepEqual(
		other.spans.map(({ spanId }) => spanId),
		await ids(),
	);
});

test("a run of 5 MB results stays small and lets others work", async () => {
	const c = chat();
	says(c, "Read it all");
	for (let i = 0; i < 20; i++) {
		replies(c, "", { calls: [{ id: `${i}` }] });
		result(c, `${i}`, "abcDEF123-_".repeat(25_000));
	}
	replies(c, "Read.");
	let longest = 0;
	let last = performance.now();
	const beat = setInterval(() => {
		longest = Math.max(longest, performance.now() - last);
		last = performance.now();
	}, 1);
	const { spans } = await recordOf(only(c), ABOUT);
	clearInterval(beat);
	assert.ok(JSON.stringify(spans).length < 1_000_000);
	assert.ok(longest < 250, `${longest.toFixed(0)} ms`);
});

test("each piece of a long run of code fits, whatever quotes it holds", async () => {
	const c = chat();
	says(c, "Refactor it");
	const code = 'say("\\"quoted\\"\\n");\n'.repeat(300);
	for (let i = 0; i < 240; i += 3) {
		const calls = [i, i + 1, i + 2].map((n) => ({
			id: `${n}`,
			name: "write",
			arguments: { path: "a.ts", content: code },
		}));
		replies(c, "I go on.", { calls });
		for (const { id } of calls) result(c, id, code);
	}
	replies(c, "", { calls: [{ id: "many", arguments: { files: Array.from({ length: 200 }, () => code) } }] });
	result(c, "many", "ok");
	replies(c, "Refactored.");
	const { spans } = await recordOf(only(c), ABOUT);
	assert.ok(spans.every((span) => JSON.stringify(span).length <= SPAN_MAX));
	const talk = spans.find(({ name }) => name === "conversation")!;
	assert.match(JSON.stringify(talk), /Refactored\./);
});

test("wait, first piece and speed, only where they were measured", () => {
	const c = chat();
	says(c, "Hi");
	const first = replies(c, "", { calls: [{ id: "1" }], output: 200, seconds: 5 });
	result(c, "1", "ok");
	const second = replies(c, "Hello.", { output: 300, seconds: 4 });
	const at = (entry: typeof first) => entry.model![0]!.timestamp!;
	const run = only(c);
	const all = figuresOf(
		run,
		new Map([
			[at(first), { first: at(first) + 1000 }],
			[at(second), { first: at(second) + 1000, words: at(second) + 1500 }],
		]),
	);
	// The first words came with the second reply.
	assert.equal(all.waitMs, at(second) + 1500 - run.start.at);
	assert.deepEqual(all.models[0]!.firstMs, [1000, 1000]);
	assert.equal(all.models[0]!.timedTokens / (all.models[0]!.timedMs / 1000), 500 / 7);
	const none = figuresOf(run);
	assert.equal(none.waitMs, null);
	assert.equal(none.models[0]!.timedMs, 0);
});

test("no speed with hidden thinking", () => {
	const c = chat();
	says(c, "Hi");
	const entry = replies(c, "Hello.", { output: 300, reasoning: 250 });
	const at = entry.model![0]!.timestamp!;
	assert.equal(figuresOf(only(c), new Map([[at, { first: at + 4000, words: at + 4000 }]])).models[0]!.timedTokens, 0);
});

test("stuck: three failures in a row, not three in all", () => {
	const c = chat();
	says(c, "Go");
	for (const [i, isError] of [true, true, false, true].entries()) {
		replies(c, "", { calls: [{ id: `${i}` }] });
		result(c, `${i}`, "x", { isError });
	}
	replies(c, "ok");
	assert.equal(figuresOf(only(c)).stuck, "");
	assert.deepEqual(figuresOf(only(c)).errors, { bash: 3 });
	const d = chat();
	says(d, "Go");
	for (let i = 0; i < 3; i++) {
		replies(d, "", { calls: [{ id: `${i}` }] });
		result(d, `${i}`, "x", { isError: true });
	}
	replies(d, "ok");
	assert.equal(figuresOf(only(d)).stuck, "bash");
});

test("files changed with nothing run after", () => {
	const did = (...steps: [name: string, input: object][]) => {
		const c = chat();
		says(c, "Go");
		for (const [i, [name, input]] of steps.entries()) {
			replies(c, "", { calls: [{ id: `${i}`, name, arguments: input }] });
			result(c, `${i}`, "ok", { name });
		}
		replies(c, "Done.");
		return figuresOf(only(c)).unchecked;
	};
	assert.equal(did(["edit", { path: "a.ts" }]), true);
	assert.equal(did(["edit", { path: "a.ts" }], ["bash", { command: "npm test" }]), false);
	assert.equal(did(["bash", { command: "npm test" }], ["write", { path: "a.ts" }]), true);
	assert.equal(did(["write", { path: "notes.md" }]), false);
	assert.equal(did(["bash", { command: "sed -i s/a/b/ a.ts" }]), true);
	assert.equal(did(["bash", { command: "sed -i s/a/b/ a.ts && npm test" }]), false);
	assert.equal(did(["read", { path: "a.ts" }]), false);
	const notes = 'cd ~/vault; sed -i "s/a/b/" "My notes.md"';
	assert.equal(did(["bash", { command: notes }]), false);
	assert.equal(did(["edit", { path: "a.ts" }], ["bash", { command: notes }]), true);
	assert.equal(did(["bash", { command: "sed -i s/a/b/ README.md a.ts" }]), true);
});
