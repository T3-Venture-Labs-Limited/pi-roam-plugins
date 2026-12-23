// A watched folder on a real server (ohmydsh's watcher.spec.ts "engine + file source"): a new file runs once, what was
// there before never does, and a restart loses nothing and repeats nothing.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { RunEntry } from "../contract.ts";
import { sleep } from "./helpers.ts";
import { automation, conversation, holding, inputs, runsOf, untilRuns, type World, world } from "./world.ts";

let w: World;
let root: string;
beforeEach(async () => {
	w = await world(["Summarised."]);
	root = join(w.folder, "meetings");
	await mkdir(join(root, "old"), { recursive: true });
	await writeFile(join(root, "old", "transcript.md"), "old");
});
afterEach(() => w.close());

const watching = () =>
	automation(
		w,
		{
			source: { kind: "file", folder: root, pattern: "transcript.md", settleSeconds: 0 },
			prompt: "Summarise {{file.path}}. {{event_fenced}}",
			target: { title: "Meeting: {{file.dirname}}", tools: "read" },
		},
		{ name: "Meetings" },
	);

/** Drops a transcript of meeting `name`. */
async function drop(name: string): Promise<string> {
	await mkdir(join(root, name), { recursive: true });
	const file = join(root, name, "transcript.md");
	await writeFile(file, "SECRET CONTENT");
	return file;
}

it("runs once for a file dropped in, never for those there before, also over a restart", async () => {
	const id = await watching();
	await sleep(700);
	const file = await drop("m2");
	const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
	assert.equal(run!.summary, "transcript.md in m2");
	await writeFile(file, "SECRET CONTENT, again");
	await sleep(700);
	await conversation(w, run!.session, async (view, waitFor) => {
		await waitFor((now) => inputs(now, RunEntry.kind).length > 0);
		const [text] = inputs(view(), RunEntry.kind);
		assert.ok(text!.includes(`Summarise ${file}.`));
		assert.ok(!text!.includes("SECRET CONTENT"), "the content is the agent's to read, never the prompt's");
	});
	assert.equal((await runsOf(w, id)).length, 1);
	await w.t.stop(context);
	await drop("while-off");
	w.t = await w.t.restart(context);
	const runs = await untilRuns(w, id, (now) => now.length === 2 && now[0]!.status === "delivered");
	assert.equal(runs[0]!.summary, "transcript.md in while-off");
	await sleep(500);
	assert.equal((await runsOf(w, id)).length, 2);
	assert.deepEqual(w.t.errors, []);
});

it("watches nothing while off, and starts afresh when switched on", async () => {
	const id = await watching();
	await sleep(500);
	await holding(w, id, async (ref, ctx) => {
		await ref.switchOn!({ on: false }, ctx);
		await drop("off");
		await sleep(500);
		await ref.switchOn!({ on: true }, ctx);
		await sleep(700);
		assert.deepEqual(await runsOf(w, id), []);
		await drop("on");
		const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
		assert.equal(run!.summary, "transcript.md in on");
	});
});
