// The row under an answer and the page, on page stand-ins: no server, nothing of his. Elements are found by their
// data-health-* attributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { answerKey } from "../answer-key.ts";
import { HealthPage, Pages } from "../contract.ts";
import { NO_CUTOFF } from "../numbers.ts";
import {
	type AnswerFigures,
	type Card,
	type Judge,
	type ListedRun,
	OwnAnswer,
	OwnHealth,
	type Rating,
	type Week,
} from "../own.ts";
import { Foot } from "../page/foot.tsx";
import { Health } from "../page/health.tsx";
import { type HealthRoute, healthRoute, START } from "../page/route.ts";

const T = (n: number) => `${n}`.padStart(32, "0");
const NONE: Rating = { thumb: "none", reasons: [], note: "" };
const FIGURES: AnswerFigures = {
	trace: T(1),
	waitMs: 1840,
	speed: 71.2,
	cost: 2.4,
	parts: [{ model: "claude-opus-5-6", replies: 12, cost: 1.7 }],
	helpers: { runs: 1, cost: 0.7 },
	calls: 23,
	failed: 1,
	tookMs: 252_000,
	rating: NONE,
};
const WEEK: Week = {
	from: Date.UTC(2026, 11, 14) as Week["from"],
	right: { yes: 78, of: 96 },
	silent: 11,
	undone: { yes: 3, of: 41 },
	trouble: { yes: 4, of: 107 },
	unchecked: 2,
	runs: 107,
	waitMs: 2100,
	slowWaitMs: 6800,
	speed: 74,
	cost: 212,
	usualCost: 1.1,
	tokens: 61_000_000,
	cachedTokens: 57_000_000,
	models: [{ model: "opus", runs: 71, waitMs: 2400, speed: 66, cost: 171, tokens: 1 }],
	projects: [
		{ project: "Shop", runs: 90, cost: 200 },
		{ project: "", runs: 17, cost: 12 },
	],
};
const JUDGE: Judge = {
	cutoff: 0.6,
	flagged: { yes: 17, of: 22 },
	found: { yes: 17, of: 20 },
	marks: 42,
	cards: 0,
	spent: 0.1,
	stopped: false,
	trouble: "",
};
const run = (n: number, more: Partial<ListedRun> = {}): ListedRun => ({
	trace: T(n),
	session: ids.session("tea"),
	conversation: "1",
	chat: `Chat ${n}`,
	project: "Shop",
	at: Date.UTC(2026, 11, 15, 13) as ListedRun["at"],
	answerEntry: 5,
	cost: 2.4,
	troubles: ["undone", "corrected"],
	tool: "",
	kind: "wrong",
	rating: NONE,
	...more,
});

type Seed = {
	readonly owner?: boolean;
	readonly phone?: boolean;
	readonly figures?: AnswerFigures | null;
	readonly judge?: Partial<Judge>;
	readonly week?: Partial<Week>;
	readonly change?: "better" | "worse" | "none";
	readonly runs?: readonly ListedRun[];
	readonly cards?: readonly Card[];
	readonly trouble?: string;
	/** The server refuses a rating with these words. */
	readonly refuses?: string;
};

let page: PageStandIns | undefined;
let calls: { readonly what: string; readonly args: unknown }[] = [];
afterEach(async () => {
	const errors = page?.errors ?? [];
	await page?.close(context);
	page = undefined;
	calls = [];
	assert.deepEqual(errors, []);
});

async function open(node: React.ReactNode, seed: Seed = {}) {
	const { owner = true, figures = FIGURES } = seed;
	const shown = standInValue<AnswerFigures | null>(figures);
	const judge = standInValue<Judge>({ ...JUDGE, ...seed.judge });
	const admit = () => constant(owner ? allow({}) : deny("owners only"));
	const took = (what: string, args: unknown) => {
		calls.push({ what, args: structuredClone(args) });
		if (seed.refuses !== undefined && what === "rate") throw new Error(seed.refuses);
		return null;
	};
	const own: StandIn = {
		serve: (host) => {
			host.serve(
				OwnAnswer,
				(params, _principal, _admitted, self) => ({
					figures: shown.watch(self),
					rate: async (rating) => {
						took("rate", { params, rating });
						shown.set({ ...FIGURES, rating });
						return null;
					},
				}),
				{ admit },
			);
			host.serve(
				OwnHealth,
				(_params, _principal, _admitted, self) => ({
					revision: constant(1),
					sending: constant({ trouble: seed.trouble ?? "", waiting: 3, dropped: 0 }),
					importing: constant({ running: false, chats: 0, left: 0, archived: 2 }),
					link: constant("http://localhost:3001/project/p"),
					judge: judge.watch(self),
					week: async ({ back }) => {
						calls.push({ what: "week", args: back });
						return {
							week: { ...WEEK, ...seed.week },
							before: { ...WEEK, right: { yes: 74, of: 88 }, waitMs: 2600 },
							days: Array.from({ length: 7 }, (_, i) => ({
								from: (WEEK.from + (i + 0.5) * 86_400_000) as Week["from"],
								runs: 20 - i,
								wrong: 3,
								cost: 30,
							})),
							change: seed.change ?? "none",
							line: [71, 74, 84, 81].map((yes, i) => ({
								from: (WEEK.from + i) as Week["from"],
								right: { yes, of: 100 },
							})),
							runs: [...(seed.runs ?? [run(1)])],
						};
					},
					rate: async (args) => took("rate", args),
					cards: async () => [...(seed.cards ?? [])],
					mark: async (args) => took("mark", args),
				}),
				{ admit },
			);
		},
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: ids.thing("health"), kind: HealthPage.name, name: "Langfuse", ticks: ["read"] }],
			},
			selections: [{ selection: Pages, workspace: ids.workspace("pi"), rows: [ids.thing("health")] }],
			builtIns: ["things"],
			serve: [own],
			allowWarnings: "the page names no chat's link: Coding isn't here",
			...(seed.phone ? { viewport: { width: 390, height: 844, phone: true } } : {}),
		},
		context,
	);
	page.render(node);
	return { shown, judge };
}

const TEXT = "There are 14 teapots.";
const foot = (more: Partial<AnswerFootProps> = {}) => (
	<Foot
		answer={{ key: "a:1797887221318", markdown: TEXT }}
		arrived={false}
		BuiltIn={({ copy, quoteButton, timeNode }) => (
			<div data-built-in="">
				{copy}
				{quoteButton}
				{timeNode}
			</div>
		)}
		copy={<button type="button">Copy</button>}
		quote={() => {}}
		quoteButton={<button type="button">Quote</button>}
		time={null}
		timeNode={<span>14:10</span>}
		{...more}
	/>
);

const one = <E extends HTMLElement>(selector: string) => document.querySelector<E>(selector);
/** Never an element in an assertion: a failure would print the whole page. */
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(check: () => void) {
	const end = Date.now() + 3_000;
	for (;;) {
		try {
			return check();
		} catch (error) {
			if (Date.now() > end) throw error;
			await sleep(5);
		}
	}
}
const there = (selector: string) => until(() => assert.ok(one(selector) !== null, `nothing matches ${selector}`));
const press = async (selector: string) => {
	await there(selector);
	await page!.user.click(one(selector)!);
};
const pressed = (selector: string) => one(selector)?.getAttribute("aria-pressed");
const made = (what: string) => calls.filter((call) => call.what === what).map(({ args }) => args);

describe("the row under an answer", () => {
	it("shows wait, speed and cost beside Copy, Quote and the time, and asks for its own run", async () => {
		await open(foot());
		await there("[data-health-figures]");
		assert.equal(textOf("[data-health-figures]"), "1.8 s to first word · 71 tokens a second · $2.40");
		assert.equal(textOf("[data-built-in]"), "CopyQuote14:10");
		await press("[data-health-figures]");
		assert.equal(
			textOf("[data-health-parts]"),
			"Model calls: claude-opus-5-6 12, $1.70. 1 helper $0.70. 23 tool calls, 1 failed. 4 min 12 s in all.",
		);
		await press("[data-health-thumb=up]");
		assert.deepEqual(made("rate"), [
			{ params: { at: 1797887221318, key: answerKey(TEXT) }, rating: { thumb: "up", reasons: [], note: "" } },
		]);
	});

	it("leaves out what wasn't measured", async () => {
		await open(foot(), { figures: { ...FIGURES, waitMs: null, speed: 0 } });
		await there("[data-health-figures]");
		assert.equal(textOf("[data-health-figures]"), "$2.40");
	});

	it("is Pi Roam's own alone for a guest, and while the run isn't known", async () => {
		await open(foot(), { owner: false });
		await sleep(60);
		assert.equal(textOf("[data-built-in]"), "CopyQuote14:10");
		assert.ok(one("[data-health-foot]") === null);
		await page!.close(context);
		page = undefined;
		await open(foot(), { figures: null });
		await sleep(60);
		assert.ok(one("[data-health-foot]") === null);
		assert.equal(textOf("[data-built-in]"), "CopyQuote14:10");
	});

	it("saves 👎 at once, then the reasons and his words; pressed again it is taken back", async () => {
		await open(foot());
		await press("[data-health-thumb=down]");
		await there("[data-health-why]");
		await press("[data-health-reason=not-done]");
		await press("[data-health-reason=wrong]");
		await page!.user.click(one("[data-health-words]")!);
		await page!.user.keyboard("15, not 14{Enter}");
		await until(() => assert.equal(made("rate").length, 4));
		assert.deepEqual(
			made("rate").map((args) => (args as { rating: Rating }).rating),
			[
				{ thumb: "down", reasons: [], note: "" },
				{ thumb: "down", reasons: ["not-done"], note: "" },
				{ thumb: "down", reasons: ["wrong", "not-done"], note: "" },
				{ thumb: "down", reasons: ["wrong", "not-done"], note: "15, not 14" },
			],
		);
		assert.ok(one("[data-health-why]") === null);
		assert.equal(pressed("[data-health-thumb=down]"), "true");
		await press("[data-health-thumb=down]");
		await until(() => assert.equal(pressed("[data-health-thumb=down]"), "false"));
		assert.deepEqual((made("rate").at(-1) as { rating: Rating }).rating, NONE);
	});

	it("follows a thumb pressed on another device", async () => {
		const { shown } = await open(foot());
		await there("[data-health-thumb=up]");
		shown.set({ ...FIGURES, rating: { ...NONE, thumb: "up" } });
		await until(() => assert.equal(pressed("[data-health-thumb=up]"), "true"));
	});

	it("says when a rating wasn't saved", async () => {
		await open(foot(), { refuses: "no room" });
		await press("[data-health-thumb=up]");
		await until(() => assert.match(document.body.textContent ?? "", /no room|went wrong|failed/i));
		assert.equal(pressed("[data-health-thumb=up]"), "false");
	});

	it("shows the cost alone on a phone, the rest on a tap", async () => {
		await open(foot(), { phone: true });
		await there("[data-health-figures]");
		assert.equal(textOf("[data-health-figures]"), "$2.40");
		await press("[data-health-figures]");
		assert.match(textOf("[data-health-parts]"), /^1\.8 s to first word, 71 tokens a second\./);
	});
});

/** The page at `at`; what it moves to shows. */
function At({ at = {} }: { readonly at?: Partial<HealthRoute> }) {
	const [value, set] = useState<HealthRoute>({ ...START, ...at });
	return <Health route={{ value, go: set, replace: set }} />;
}
const CARDS = [1, 2].map((n) => ({
	trace: T(n),
	request: `Ask ${n}`,
	answer: "It is **so**.\n\n![x](https://example.com/x.png)",
	next: "No.",
}));

describe("the page", () => {
	it("leads with right first time and says no clear change", async () => {
		await open(<At />);
		await there("[data-health-right]");
		assert.equal(textOf("[data-health-right]"), "81%");
		assert.equal(textOf("[data-health-change]"), "The week before 84% of 88: no clear change");
		assert.equal(textOf("[data-health-figure=undone] dd"), "3 of 41");
		assert.match(textOf("[data-health-figure=wait]"), /2\.1 s.*Before: 2\.6 s\.Slowest tenth 6\.8 s\./);
		assert.match(textOf("[data-health-table=models]"), /opus712\.4 s66\$171/);
		assert.match(textOf("[data-health-judge]"), /right in 17 of 22/);
	});

	it("shows each day's runs, also to who can't see the bars", async () => {
		await open(<At />);
		await there("[data-health-day]");
		assert.equal(document.querySelectorAll("[data-health-day]").length, 7);
		assert.equal(
			one("[data-health-day='20']")?.getAttribute("aria-label"),
			"December 14: 20 runs, 3 went wrong, $30.00",
		);
	});

	it("shows no number before he marked answers, and leads to them", async () => {
		await open(<At />, { judge: { cutoff: NO_CUTOFF, marks: 0, cards: 2 }, cards: CARDS });
		await there("[data-health-right]");
		assert.equal(textOf("[data-health-right]"), "No number yet");
		assert.equal(textOf("[data-health-go-mark]"), "Mark 2 answers");
		await press("[data-health-go-mark]");
		await there("[data-health-card]");
		assert.match(textOf("[data-health-card]"), /1 of 2/);
		assert.match(textOf("[data-health-text=cardRequest]"), /Ask 1/);
		// As in a chat, but nothing is fetched from anywhere.
		assert.equal(textOf("[data-health-text=cardAnswer] strong"), "so");
		assert.ok(one("[data-health-text=cardAnswer] img") === null);
		await press("[data-health-no]");
		await until(() => assert.match(textOf("[data-health-text=cardRequest]"), /Ask 2/));
		await press("[data-health-yes]");
		await there("[data-health-marked]");
		assert.deepEqual(made("mark"), [
			{ trace: T(1), wrong: true },
			{ trace: T(2), wrong: false },
		]);
	});

	it("takes marks from the keyboard, but no letter with a modifier", async () => {
		await open(<At at={{ tab: "mark" }} />, { judge: { cards: 2 }, cards: CARDS });
		await there("[data-health-card]");
		await page!.user.keyboard("{Control>}n{/Control}s");
		await until(() => assert.match(textOf("[data-health-text=cardRequest]"), /Ask 2/));
		await page!.user.keyboard("n");
		await there("[data-health-marked]");
		assert.deepEqual(made("mark"), [{ trace: T(2), wrong: true }]);
	});

	it("says a week with few answers can't be compared", async () => {
		await open(<At />, { week: { right: { yes: 5, of: 6 } } });
		await there("[data-health-change]");
		assert.match(textOf("[data-health-change]"), /too few answers to compare/);
	});

	it("lists what went wrong with thumbs of its own, also a run that broke off", async () => {
		await open(<At at={{ tab: "wrong" }} />, {
			runs: [run(1), run(2, { troubles: ["failed", "stuck"], tool: "bash" })],
		});
		await there(`[data-health-run="${T(2)}"]`);
		assert.match(textOf(`[data-health-run="${T(2)}"]`), /Failed, Stuck on a tool: bash/);
		await press(`[data-health-run="${T(2)}"] [data-health-thumb=down]`);
		await until(() =>
			assert.deepEqual(made("rate"), [{ trace: T(2), rating: { thumb: "down", reasons: [], note: "" } }]),
		);
	});

	it("leads from a kind of trouble to its runs, and back to all", async () => {
		await open(<At />, { runs: [run(1), run(2, { troubles: ["failed"] }), run(3, { troubles: ["failed"] })] });
		await press("[data-health-kind=failed]");
		await until(() => assert.equal(document.querySelectorAll("[data-health-run]").length, 2));
		assert.equal(pressed("[data-health-pick=failed]"), "true");
		await press("[data-health-pick='']");
		await until(() => assert.equal(document.querySelectorAll("[data-health-run]").length, 3));
	});

	it("shows more of a long list only when asked", async () => {
		await open(<At at={{ tab: "wrong" }} />, { runs: Array.from({ length: 44 }, (_, i) => run(i + 1)) });
		await there("[data-health-more]");
		assert.equal(document.querySelectorAll("[data-health-run]").length, 40);
		await press("[data-health-more]");
		await until(() => assert.equal(document.querySelectorAll("[data-health-run]").length, 44));
	});

	it("says what waits while Langfuse is away, with the numbers still there", async () => {
		await open(<At />, { trouble: "Langfuse can't be reached." });
		await there("[data-health-right]");
		assert.match(textOf("[data-health-notices]"), /can't be reached\. 3 pieces wait/);
	});

	it("names the archived chats that are left out", async () => {
		await open(<At />);
		await there("[data-health-archived]");
		assert.equal(textOf("[data-health-archived]"), "2 archived chats can't be read, so their runs are left out.");
	});

	it("goes to earlier weeks and back", async () => {
		await open(<At />);
		await press("[data-health-earlier]");
		// React starts a page twice while testing.
		await until(() => assert.deepEqual([...new Set(made("week"))], [0, 1]));
		await press("[data-health-today]");
		await until(() => assert.ok(one("[data-health-today]") === null));
	});

	it("tells a guest nothing", async () => {
		await open(<At />, { owner: false });
		await there("[data-health-refused]");
		assert.deepEqual(calls, []);
	});

	it("keeps its tab, week and kind in the address, and takes nothing else", () => {
		for (const [value, path] of [
			[START, []],
			[{ ...START, tab: "mark" }, ["mark"]],
			[{ ...START, back: 3 }, ["week", "3"]],
			[{ tab: "wrong", back: 0, kind: "stuck" }, ["wrong", "0", "stuck"]],
		] as const) {
			assert.deepEqual(healthRoute.format(value), path);
			assert.deepEqual(healthRoute.parse(path)?.value, value);
		}
		for (const bad of [["else"], ["week", "x"], ["week", "99"], ["wrong", "0", "else"], ["week", "1", "", "more"]])
			assert.equal(healthRoute.parse(bad), undefined);
	});
});
