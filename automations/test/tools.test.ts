// The agents' tools on a real worker with a faux model: one call makes an automation that works.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { computerZone } from "../clock.ts";
import type { AutomationId } from "../contract.ts";
import { localIn, ROOT } from "./world.ts";

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const TOOLS = "tools.superdao__automations__automation__";
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

/** Asks the agent, which runs `code`; its script's answer. */
async function ran(code: string): Promise<unknown> {
	h.respond([script(code), said("Done.")]);
	assert.equal((await h.ask("Please.", context)).status, "done");
	const { text } = h.results().at(-1)!;
	return JSON.parse(text.slice(text.search(/[[{]/)));
}

it("makes an automation that wakes its session at the time asked, then reads, changes and switches it", async () => {
	const made = (await ran(
		`return await ${TOOLS}make({ name: "Remind", prompt: "Remind them of the call.", ` +
			`when: { kind: "once", at: "${localIn(4_000, "Asia/Jakarta")}", timeZone: "Asia/Jakarta" } });`,
	)) as { automation: AutomationId; enabled: boolean; next: string[]; note: string };
	assert.deepEqual([made.enabled, made.note, made.next.length], [true, "", 1]);
	assert.match(made.next[0]!, /\(Asia\/Jakarta\)$/);
	const { runs } = (await poll(
		`return await ${TOOLS}runs({ automation: "${made.automation}" });`,
		(value) => !["starting", undefined].includes((value as { runs: { outcome: string }[] }).runs[0]?.outcome),
	)) as { runs: { session: string }[] };
	assert.equal(runs[0]!.session, h.session);
	assert.ok(!("line" in runs[0]!), "what came out isn't for agents");
	// Without naming one: every automation in the session's reach, each run with whose it is.
	const all = (await ran(`return await ${TOOLS}runs({ limit: 5 });`)) as {
		runs: { automation: string; name: string }[];
	};
	assert.deepEqual(
		all.runs.map(({ automation, name }) => [automation, name]),
		[[made.automation, "Remind"]],
	);

	const changed = (await ran(
		`await ${TOOLS}change({ automation: "${made.automation}", when: { kind: "weekdays", time: "09:00", timeZone: "Asia/Jakarta" } }); ` +
			`await ${TOOLS}switch({ automation: "${made.automation}", on: true }); ` +
			`const { settings, standing } = await ${TOOLS}read({ automation: "${made.automation}" }); return { settings, standing };`,
	)) as {
		settings: { source: { times: { rule: string } }; prompt: string };
		standing: { enabled: boolean; next: string[] };
	};
	assert.match(changed.settings.source.times.rule, /BYDAY=MO,TU,WE,TH,FR$/);
	assert.equal(changed.settings.prompt, "Remind them of the call.");
	assert.deepEqual([changed.standing.enabled, changed.standing.next.length], [true, 3]);
});

/** Runs `code` until `done` holds of its answer. */
async function poll(code: string, done: (value: unknown) => boolean): Promise<unknown> {
	for (let turn = 0; turn < 60; turn++) {
		const value = await ran(code);
		if (done(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error("it never came to it");
}

it("follows this computer's time zone when none is named, and says which that is now", async () => {
	const here = computerZone();
	const { made, read, times } = (await ran(
		`const made = await ${TOOLS}make({ name: "Noon", prompt: "Say hello.", when: { kind: "daily", time: "12:00" } }); ` +
			`const { settings } = await ${TOOLS}read({ automation: made.automation }); ` +
			`const times = await ${TOOLS}times({ when: { kind: "once", at: "2099-12-24T09:00" } }); ` +
			`return { made, read: settings.source.times, times };`,
	)) as {
		made: { followsComputer: boolean; timeZone: string; next: string[] };
		read: { rule: string };
		times: { next: string[] };
	};
	assert.deepEqual([made.followsComputer, made.timeZone], [true, here]);
	assert.ok(made.next.length === 3 && made.next.every((next) => next.endsWith(`12:00 (${here})`)), made.next.join());
	assert.match(read.rule, /^DTSTART:\d{8}T120000\nRRULE:FREQ=DAILY$/);
	assert.deepEqual(times.next, [`Thu, 24 Dec 2099, 09:00 (${here})`]);
});

it("previews times without making anything, and says why a rule can't be read", async () => {
	const answer = (await ran(
		`return [await ${TOOLS}times({ when: { kind: "daily", time: "09:00", timeZone: "Asia/Jakarta" }, count: 2 }), ` +
			`await ${TOOLS}times({ when: { kind: "rule", rule: "every day" } })];`,
	)) as { next: string[]; problem: string }[];
	assert.equal(answer[0]!.next.length, 2);
	assert.match(answer[0]!.next[0]!, /09:00 \(Asia\/Jakarta\)/);
	assert.match(answer[1]!.problem, /DTSTART/);
});
