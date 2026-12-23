import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Keys } from "../keys.ts";
import { Langfuse } from "../langfuse.ts";
import { Queue, type Score } from "../queue.ts";
import { Sender } from "../sender.ts";
import { type Fakes, fakes } from "./fakes.ts";

let f: Fakes;
let n = 0;
before(async () => {
	f = await fakes();
});
after(() => f.close());
beforeEach(() => {
	f.langfuse = "usual";
	f.refuses = "";
	f.spans.clear();
	f.scores.clear();
	f.brought.clear();
	f.key("LANGFUSE_PI_ROAM_SECRET_KEY", "sk-made-up");
});

const never = new AbortController().signal;
const T = "a".repeat(32);
const spans = (id: string, text = "") => JSON.stringify([{ traceId: T, spanId: id, name: text, attributes: [] }]);
const score = (value: Score["value"]): Score => ({
	id: "s1",
	trace: T,
	name: "owner_thumb",
	value,
	type: "CATEGORICAL",
	at: 1_000,
});
const begin = (dir = join(f.dir, `q${n++}`), limit?: number) => {
	const queue = new Queue(dir, limit);
	return { dir, queue, sender: new Sender(queue, new Langfuse(new Keys()), () => {}) };
};

test("spans and scores arrive once, in the order they came", async () => {
	const { queue, sender } = begin();
	queue.putSpans(T, "0", spans("one"));
	queue.putSpans(T, "1", spans("two"));
	queue.putScore(score("up"));
	await sender.empty(never);
	assert.deepEqual(
		[...f.brought],
		[
			["one", 1],
			["two", 1],
		],
	);
	assert.equal([...f.scores.values()][0]?.value, "up");
	assert.equal(queue.waiting, 0);
	assert.equal(sender.trouble, "");
});

test("down for a day: everything waits, also over a restart, and comes once", async () => {
	const { dir, queue, sender } = begin();
	f.langfuse = "down";
	queue.putSpans(T, "0", spans("one"));
	await sender.empty(never);
	assert.equal(sender.trouble, "Langfuse can't be reached.");
	assert.equal(queue.waiting, 1);
	const again = begin(dir);
	assert.equal(again.queue.waiting, 1);
	f.langfuse = "usual";
	await again.sender.empty(never);
	assert.deepEqual([...f.brought], [["one", 1]]);
});

test("while it is away it isn't asked at every look", async () => {
	const { queue, sender } = begin();
	f.langfuse = 503;
	queue.putSpans(T, "0", spans("one"));
	await sender.empty(never);
	f.langfuse = "usual";
	await sender.empty(never);
	assert.equal(f.brought.size, 0);
	await sender.empty(never, true);
	assert.equal(f.brought.size, 1);
	assert.equal(sender.trouble, "");
});

test("a refused key is said, and read again", async () => {
	const { queue, sender } = begin();
	f.key("LANGFUSE_PI_ROAM_SECRET_KEY", "sk-old");
	queue.putSpans(T, "0", spans("one"));
	await sender.empty(never);
	assert.equal(sender.trouble, "Langfuse refused the keys in Secrets.");
	f.key("LANGFUSE_PI_ROAM_SECRET_KEY", "");
	await sender.empty(never, true);
	assert.match(sender.trouble, /no LANGFUSE_PI_ROAM_SECRET_KEY in Secrets/);
	f.key("LANGFUSE_PI_ROAM_SECRET_KEY", "sk-made-up");
	await sender.empty(never, true);
	assert.equal(f.brought.size, 1);
});

test("a piece Langfuse never takes holds up nothing else", async () => {
	const { queue, sender } = begin();
	f.refuses = "broken";
	queue.putSpans(T, "0", spans("one"));
	queue.putSpans(T, "1", spans("two", "broken"));
	queue.putSpans(T, "2", spans("three"));
	await sender.empty(never);
	assert.deepEqual([...f.brought.keys()].sort(), ["one", "three"]);
	assert.equal(queue.waiting, 0);
	assert.equal(queue.dropped, 1);
});

test("a changed score takes the first one's place; taken back it is gone", async () => {
	const { queue, sender } = begin();
	for (const value of ["up", "down"] as const) {
		queue.putScore(score(value));
		await sender.empty(never);
	}
	assert.deepEqual(
		[...f.scores.values()].map(({ value }) => value),
		["down"],
	);
	queue.putScore(score(null));
	await sender.empty(never);
	assert.equal(f.scores.size, 0);
});

test("a full queue drops the oldest and says how many", () => {
	const { queue } = begin(undefined, 1_000);
	for (let i = 0; i < 20; i++) queue.putSpans(T, `${i}`, spans(`s${i}`));
	assert.ok(queue.dropped > 0);
	assert.equal(queue.waiting + queue.dropped, 20);
	assert.ok(queue.next(1e6).at(-1)?.file.includes(".19."));
});

test("a wrong address loses nothing: it is said, and everything waits", async () => {
	const { queue, sender } = begin();
	queue.putSpans(T, "0", spans("one"));
	queue.putScore(score("up"));
	f.langfuse = 404;
	await sender.empty(never);
	assert.deepEqual([queue.waiting, queue.dropped], [2, 0]);
	assert.match(sender.trouble, /404/);
	f.langfuse = "usual";
	await sender.empty(never, true);
	assert.deepEqual([queue.waiting, sender.trouble], [0, ""]);
});
