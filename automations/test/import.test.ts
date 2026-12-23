// The import of ohmydsh's schedules and triggers: every entry made switched off, its times as they were, what has no
// counterpart said, and a second import keeping what the first made. The files are in ohmydsh's own form, with made-up
// content.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { PI_WORKSPACE, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { refused } from "@earendil-works/pi-roam/v1/testing";
import { computerZone } from "../clock.ts";
import { SwitchesKind } from "../contract.ts";
import { modelFor } from "../import.ts";
import { as, asServer, holding, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world();
});
afterEach(() => w.close());

const task = (id: string, record: object, target: object) => ({
	[id]: { record: { id, title: `Task ${id}`, prompt: `Do ${id}.`, ...record }, status: "active", target },
});
const SCHEDULES = {
	unit: { name: "schedule", version: 2 },
	global: null,
	tables: {
		tasks: {
			...task(
				"a",
				{ kind: "rrule", rrule: "DTSTART;TZID=Asia/Jakarta:20261113T100000\nRRULE:FREQ=DAILY" },
				{ kind: "session", sessionId: "session-1" },
			),
			...task(
				"b",
				{
					kind: "rrule",
					rrule: "DTSTART;TZID=Asia/Jakarta:20261202T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=30",
				},
				{ kind: "session", sessionId: "session-1" },
			),
			...task("c", { kind: "daily", time: "08:30:00.000", timeZone: "Europe/Berlin" }, { kind: "new", create: {} }),
			...task("d", { kind: "every", everySeconds: 900 }, { kind: "new", create: { cwd: "/no/such/folder" } }),
			...task("e", { kind: "cron", expression: "0 9 * * *", timeZone: "UTC" }, { kind: "new", create: {} }),
		},
	},
};
const trigger = (id: string, source: object, target: object = {}) => ({
	id,
	name: `Trigger ${id}`,
	description: "",
	enabled: true,
	source,
	target: {
		mode: "new",
		cwd: "",
		model: null,
		sandbox: "read-only",
		tools: "read",
		title: "T {{file.name}}",
		...target,
	},
	prompt: "Look at {{event_fenced}}",
	limits: { maxPerHour: 3, minIntervalSec: 30 },
	maxEventChars: 9_000,
});
const TRIGGERS = {
	version: 1,
	paused: false,
	automations: [
		trigger("f", {
			kind: "file",
			path: "~/meetings",
			pattern: "transcript.md",
			settleMs: 8000,
			ignoreExisting: true,
		}),
		trigger("h", { kind: "webhook", auth: "hmac-sha256", events: ["push"] }, { tools: "standard" }),
		trigger(
			"s",
			{ kind: "composio", triggerSlug: "SLACK_MESSAGE", triggerConfig: { channel_id: "C1" } },
			{
				allowTools: ["SLACK_SEND_MESSAGE"],
				allowToolkits: ["slack"],
				mode: "reuse",
				model: { provider: "grok", model: "grok-9", reasoningEffort: "high" },
			},
		),
	],
};

/** Runs the import as the owner, into `workspace` (the project). */
async function imported(workspace = w.home, follow?: boolean) {
	const { pi, switches } = await asServer(w, async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SwitchesKind.name });
		return {
			pi: await (await ctx.get(Things, {})).pi({}, ctx),
			switches: await until(thing, (id) => id !== "", ctx),
		};
	});
	return as(w, w.owner, async (ctx) =>
		(await ctx.get(SwitchesKind.contract, { workspace: pi, thing: switches })).importOhmydsh!(
			{ workspace, ...(follow === undefined ? {} : { follow }) },
			ctx,
		),
	);
}

it("makes every entry it can, off, with its own times, and keeps them at a second import", async () => {
	assert.deepEqual(await imported(), { found: false, rows: [] });
	const dsh = join(w.t.home, ".dsh");
	await mkdir(join(dsh, "storages"), { recursive: true });
	await mkdir(join(dsh, "triggers"));
	const files = [join(dsh, "storages", "schedule.json"), join(dsh, "triggers", "automations.json")] as const;
	await writeFile(files[0], JSON.stringify(SCHEDULES));
	await writeFile(files[1], JSON.stringify(TRIGGERS));

	const { rows } = await imported();
	assert.deepEqual(
		rows.map(({ name, outcome }) => `${name}: ${outcome}`),
		[
			"Task a: made",
			"Task b: made",
			"Task c: made",
			"Task d: made",
			"Task e: left-out",
			"Trigger f: made",
			"Trigger h: made",
			"Trigger s: made",
		],
	);
	const row = (name: string) => rows.find((each) => each.name === name)!;
	// 10:00 in Jakarta, always 03:00 UTC.
	assert.match(new Date(row("Task a").nextAt).toISOString(), /T03:00:00/);
	assert.equal(row("Task a").timeZone, "Asia/Jakarta");
	assert.match(new Date(row("Task b").nextAt).toISOString(), /T02:30:00/);
	assert.match(row("Task a").notes.join(), /shared its chat with "Task b"/);
	assert.match(row("Task d").notes.join(), /\/no\/such\/folder isn't there/);
	assert.match(row("Task e").notes.join(), /cron/);
	assert.match(row("Trigger s").notes.join(), /Composio events can't start runs here yet[\s\S]*grok-9 isn't offered/);

	for (const { automation } of rows) {
		if (automation === undefined) continue;
		await holding(w, automation, async (ref) => {
			assert.deepEqual(
				[ref.enabled!.value, ref.status!.value.off, ref.status!.value.nextAt],
				[false, "imported", 0],
			);
		});
	}
	await holding(w, row("Trigger f").automation!, async (ref, ctx) => {
		const { source, target, limits } = ref.settings!.value;
		assert.deepEqual(source, { kind: "file", folder: "~/meetings", pattern: "transcript.md", settleSeconds: 8 });
		assert.deepEqual([target.session, target.tools, target.title], ["new", "read", "T {{file.name}}"]);
		assert.deepEqual([limits.perHour, limits.gapSeconds, limits.eventChars], [3, 30, 9_000]);
		await ref.change!({ prompt: "Mine." }, ctx);
	});
	assert.match(
		row("Trigger s").notes.join(),
		/without asking, Pi doesn't: SLACK_SEND_MESSAGE\.[\s\S]*doesn't: slack\./,
	);
	await holding(w, row("Trigger s").automation!, async (ref, ctx) => {
		// Kept whole, its filter and what its runs were allowed too, for the day Composio events start runs here.
		const { source } = ref.settings!.value;
		assert.deepEqual(source.kind === "composio" && JSON.parse(source.detail!), {
			kind: "composio",
			triggerSlug: "SLACK_MESSAGE",
			triggerConfig: { channel_id: "C1" },
			allowTools: ["SLACK_SEND_MESSAGE"],
			allowToolkits: ["slack"],
		});
		await refused(ref.switchOn!({ on: true }, ctx), "invalid", "noComposio");
	});

	// Whatever place is named the second time, Pi by its alias here.
	const again = (await imported(PI_WORKSPACE)).rows;
	assert.deepEqual(
		again.map((each) => [each.outcome, each.automation]),
		rows.map((each) => [each.outcome === "made" ? "kept" : each.outcome, each.automation]),
	);
	await holding(w, row("Trigger f").automation!, async (ref) => {
		assert.equal(ref.settings!.value.prompt, "Mine.");
	});
	assert.deepEqual(await readFile(files[0], "utf8"), JSON.stringify(SCHEDULES));
});

it("makes times of day follow this computer when asked, and leaves intervals as they are", async () => {
	const dsh = join(w.t.home, ".dsh");
	await mkdir(join(dsh, "storages"), { recursive: true });
	await writeFile(join(dsh, "storages", "schedule.json"), JSON.stringify(SCHEDULES));
	const { rows } = await imported(w.home, true);
	const here = computerZone();
	const rule = async (name: string) => {
		const row = rows.find((each) => each.name === name)!;
		return holding(w, row.automation!, async (ref) => {
			const { source } = ref.settings!.value;
			assert.equal(ref.enabled!.value, false);
			return [source.kind === "schedule" && source.times.kind === "repeat" ? source.times.rule : "", row.timeZone];
		});
	};
	assert.deepEqual(await rule("Task a"), ["DTSTART:20261113T100000\nRRULE:FREQ=DAILY", here]);
	assert.deepEqual(await rule("Task b"), [
		"DTSTART:20261202T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=30",
		here,
	]);
	assert.match((await rule("Task c"))[0]!, /^DTSTART:\d{8}T083000\n/);
	assert.match((await rule("Task d"))[0]!, /^DTSTART:\d{8}T\d{6}Z\nRRULE:FREQ=MINUTELY;INTERVAL=15$/);
	assert.match(rows.find((each) => each.name === "Task a")!.notes.join(), /kept in Asia\/Jakarta; here it follows/);
});

it("finds DSH's model by its id or name, and says which", () => {
	const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const model = (id: string, name: string) => ({ model: id, name, reasoning: true, contextWindow: 1, cost });
	const offered = [
		{
			provider: "p1",
			name: "OpenRouter",
			providerName: "OpenRouter",
			models: [model("x-ai/grok-4.7", "xAI: Grok 4.7")],
		},
		{
			provider: "p2",
			name: "Claude",
			providerName: "Anthropic",
			models: [model("claude-sonnet-5-5", "Claude Sonnet 5.5")],
		},
	] as unknown as Parameters<typeof modelFor>[1];
	const notes: string[] = [];
	assert.deepEqual(modelFor({ provider: "claude", model: "claude-sonnet-5-5", effort: "medium" }, offered, notes), {
		provider: "p2",
		model: "claude-sonnet-5-5",
		thinking: "medium",
	});
	assert.deepEqual(modelFor({ provider: "grok", model: "grok-4.7", effort: "high" }, offered, notes), {
		provider: "p1",
		model: "x-ai/grok-4.7",
		thinking: "high",
	});
	assert.equal(modelFor({ provider: "a", model: "none-1", effort: undefined }, offered, notes), null);
	assert.match(
		notes.join("\n"),
		/Claude Sonnet 5\.5 of Claude[\s\S]*Grok 4\.7 of OpenRouter[\s\S]*isn't offered here/,
	);
});
