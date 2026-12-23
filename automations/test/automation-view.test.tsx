// An automation's page on page stand-ins: an Editor changes, saves, runs and switches it; what was typed survives a
// refusal; a Viewer sees everything and can change nothing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, invalid, ordered } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	AutomationKind,
	AutomationView,
	ComputerClock,
	FIRST_LIMITS,
	RunRow,
	type Settings,
	type SettingsChange,
	type Status,
} from "../contract.ts";
import web from "../web.tsx";
import { listed, mine, ran } from "./mine.ts";

const pi = ids.workspace("pi");
const automation = ids.thing("a1", AutomationKind);
const EDITOR = ["read", "edit", "secret"];
const BRIEFING = listed("Briefing", { automation });

const SETTINGS: Settings = {
	description: "",
	source: { kind: "schedule", times: { kind: "repeat", rule: "DTSTART;TZID=UTC:20261220T090000\nRRULE:FREQ=DAILY" } },
	prompt: "Brief me.",
	limits: FIRST_LIMITS,
	target: { session: "new", model: null, tools: "all", title: "", location: null },
};
const STATUS: Status = {
	nextAt: Date.parse("2099-01-01T09:00:00Z") as Status["nextAt"],
	failures: 0,
	off: "",
	actsAs: { kind: "server" },
	hookPath: "",
	secretHint: "",
	session: "" as Status["session"],
	paused: false,
};

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let own: ReturnType<typeof mine>;
let refusing: boolean;
let zone: ReturnType<typeof standInValue<string>>;
const calls: string[] = [];
const changes: SettingsChange[] = [];
beforeEach(async () => {
	refusing = false;
	calls.length = 0;
	changes.length = 0;
	zone = standInValue<string>("Asia/Jakarta");
	own = mine([BRIEFING]);
	const settings = standInValue<Settings>(SETTINGS);
	const enabled = standInValue<boolean>(true);
	const status = standInValue<Status>(STATUS);
	const runs = standInRows("runs", ordered(RunRow, { key: ["run"] }), []);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: automation, kind: AutomationKind.name, name: "Briefing", ticks: EDITOR }],
			},
			serve: [
				runs,
				{
					serve: (host) =>
						host.serve(
							ComputerClock,
							(_params, _principal, _admitted, self) => ({ timeZone: zone.watch(self) }),
							{
								admit: () => constant(allow({})),
							},
						),
				},
				own.standIn,
				standIn(AutomationKind, ({ self }) => ({
					settings: () => settings.watch(self),
					enabled: () => enabled.watch(self),
					status: () => status.watch(self),
					runs: () => runs.list(self, "runs").value,
					log: async () => ({ runs: [] }),
					moreRuns: async () => null,
					change: async (change: SettingsChange) => {
						if (refusing) throw invalid("args", "automations: no");
						changes.push(change);
						settings.set({ ...settings.value, ...change } as Settings);
						return null;
					},
					switchOn: async ({ on }: { on: boolean }) => {
						calls.push(`switch ${on}`);
						enabled.set(on);
						return null;
					},
					runNow: async () => {
						calls.push("run");
						return {} as RunRow;
					},
					preview: async () => ({ prompt: "[SCHEDULED RUN] Brief me.", title: "Briefing" }),
					newSecret: async () => ({ secret: "whsec_x" }),
				})),
			],
			builtIns: ["chrome", "coding", "things", "transcript", "mentions", "preferences"],
			facets: [{ name: "superdao.automations", facet: web }],
			address: `/w/${pi}/t/${automation}?view=${AutomationView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

const query = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const prompt = () => page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Instructions" });

it("saves what an Editor changed, keeps it through a refusal, and discards it when asked", async () => {
	const field = await prompt();
	assert.ok(query("[data-automation-save]") === null, "nothing to save yet");
	await page.user.clear(field);
	await page.user.type(field, "Brief me well.");
	refusing = true;
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await waitFor(() => assert.ok(query("[data-error-line]") !== null, "the refusal's line"));
	assert.equal((await prompt()).value, "Brief me well.");
	refusing = false;
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.ok(query("[data-automation-save]") === null, "saved"));
	assert.equal(changes[0]!.prompt, "Brief me well.");
	// The rule it had is the rule it keeps.
	assert.deepEqual(changes[0]!.source, SETTINGS.source);
	await page.user.type(await prompt(), " More.");
	await page.user.click(await page.screen.findByRole("button", { name: "Discard changes" }));
	assert.equal((await prompt()).value, "Brief me well.");
	assert.deepEqual(page.errors, []);
});

it("changes a fixed time to follow this computer's zone, which the row names live", async () => {
	const field = (name: string) => query<HTMLElement>(`[data-automation-field="${name}"]`);
	const note = () => query("[data-automation-follows]")?.textContent ?? "";
	await prompt();
	assert.equal(query<HTMLInputElement>('input[data-automation-field="timeZone"]')?.value, "UTC");
	await page.user.click(field("follows")!.querySelector("button") ?? field("follows")!);
	await page.user.click(await page.screen.findByRole("option", { name: "This computer's" }));
	await waitFor(() => assert.match(note(), /in Asia\/Jakarta now/));
	assert.equal(field("timeZone"), null);
	zone.set("Europe/Paris");
	await waitFor(() => assert.match(note(), /in Europe\/Paris now/));
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(changes.length, 1));
	const { source } = changes[0]!;
	assert.ok(source?.kind === "schedule" && source.times.kind === "repeat");
	assert.match(source.times.rule, /^DTSTART:\d{8}T090000\nRRULE:FREQ=DAILY$/);
	assert.deepEqual(page.errors, []);
});

it("says a missing prompt instead of sending it", async () => {
	await page.user.clear(await prompt());
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await page.screen.findByText("Write what the agent should do.");
	assert.deepEqual(changes, []);
});

it("runs it, switches it, and shows the exact text a run would send", async () => {
	await page.user.click(await page.screen.findByRole("button", { name: "Run now" }));
	await page.user.click(page.screen.getByRole("switch"));
	await waitFor(() => assert.deepEqual(calls, ["run", "switch false"]));
	await page.user.click(page.screen.getByRole("button", { name: "Preview" }));
	await page.screen.findByText("[SCHEDULED RUN] Brief me.");
	assert.deepEqual(page.errors, []);
});

it("shows a Viewer everything and offers no change", async () => {
	await prompt();
	page.behavior.setTicks(automation, ["read"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Run now" }) === null));
	const field = await prompt();
	assert.equal(field.value, "Brief me.");
	assert.equal(field.readOnly, true);
	assert.ok(page.screen.queryByRole("textbox", { name: "Time zone" }) === null, "nothing to type a zone in");
	assert.ok(page.screen.getByRole("button", { name: "Preview" }) !== null);
	assert.deepEqual(page.errors, []);
});

it("shows how its runs ended, live: what came out, how long it took, and why one didn't work", async () => {
	await page.screen.findByText("It hasn't run yet.");
	const now = Date.now();
	const running = ran(BRIEFING, now - 1_000, { outcome: "running", line: "", endedAt: 0 as never });
	const rows = [
		ran(BRIEFING, now - 60_000, { line: "Two calls today", endedAt: (now - 15_000) as never }),
		ran(BRIEFING, now - 120_000, { outcome: "failed", reason: "model_error", error: "Overloaded", line: "" }),
		ran(BRIEFING, now - 180_000, {
			outcome: "ignored",
			reason: "filtered",
			source: "webhook",
			summary: "ping",
			line: "",
			session: "" as never,
		}),
		ran(BRIEFING, now - 240_000, { outcome: "started", line: "", endedAt: 0 as never }),
	];
	own.runs([running, ...rows]);
	await page.screen.findByText("Two calls today");
	page.screen.getByText("45 s");
	page.screen.getByText("Overloaded");
	page.screen.getByText("ping");
	const words = () =>
		[...document.querySelectorAll("[data-run]")].map((row) => row.getAttribute("data-automation-run"));
	assert.deepEqual(words(), ["running", "done", "failed", "ignored", "started"]);
	own.runs([{ ...running, outcome: "done", line: "And done", endedAt: (now + 1_000) as never }, ...rows]);
	await page.screen.findByText("And done");
	assert.deepEqual(page.errors, []);
});
