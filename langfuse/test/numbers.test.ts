import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Counted,
	changeOf,
	cutoffOf,
	daysOf,
	difference,
	interval,
	NO_CUTOFF,
	troublesOf,
	usualFrom,
	weekFrom,
	weekOf,
} from "../numbers.ts";

const run = (more: Partial<Counted> = {}): Counted => ({
	trace: "a".repeat(32),
	conversation: "1",
	by: "person",
	parent: "",
	startedAt: 1 as Counted["startedAt"],
	endedAt: 2 as Counted["endedAt"],
	ending: "answered",
	answerAt: 2 as Counted["answerAt"],
	answerKey: "k",
	models: [
		{
			model: "opus",
			replies: 1,
			cost: 1,
			input: 10,
			cached: 1000,
			kept: 0,
			output: 200,
			timedTokens: 200,
			timedMs: 4000,
			firstMs: [1000],
		},
	],
	cost: 1,
	upkeep: 0,
	waitMs: 2000,
	calls: 0,
	errors: [],
	stuck: "",
	unchecked: false,
	saysDone: false,
	during: 0,
	imported: false,
	project: "Shop",
	replyAt: 3,
	corrected: 0.05,
	unclear: 0.05,
	mark: "",
	thumb: "none",
	...more,
});
const times = (n: number, more: Partial<Counted>) => Array.from({ length: n }, () => run(more));

test("a week begins on Monday in his time zone, also when the clocks change", () => {
	const sunday = Date.UTC(2026, 11, 20, 20);
	assert.equal(new Date(weekOf(sunday, "Europe/Berlin", 0).from).toISOString(), "2026-12-13T23:00:00.000Z");
	assert.equal(new Date(weekOf(sunday, "Asia/Jakarta", 0).from).toISOString(), "2026-12-20T17:00:00.000Z");
	assert.equal(new Date(weekOf(sunday, "Europe/Berlin", 1).from).toISOString(), "2026-12-06T23:00:00.000Z");
	const october = weekOf(Date.UTC(2026, 9, 28), "Europe/Berlin", 1);
	assert.equal((october.to - october.from) / 3_600_000, 169);
});

test("only a difference larger than chance is called one", () => {
	assert.equal(changeOf({ yes: 66, of: 85 }, { yes: 74, of: 90 }), "none");
	assert.equal(changeOf({ yes: 26, of: 30 }, { yes: 30, of: 30 }), "none");
	assert.equal(changeOf({ yes: 60, of: 100 }, { yes: 85, of: 100 }), "worse");
	assert.equal(changeOf({ yes: 85, of: 100 }, { yes: 60, of: 100 }), "better");
	// Too few to compare, however different.
	assert.equal(changeOf({ yes: 0, of: 29 }, { yes: 100, of: 100 }), "none");
});

test("the intervals are the published ones", () => {
	const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 0.0006, `${got} ${want}`);
	// Newcombe 1998, method 10: 56/70 and 48/80.
	const [low, high] = difference({ yes: 56, of: 70 }, { yes: 48, of: 80 });
	near(low, 0.0524);
	near(high, 0.3339);
	near(interval({ yes: 0, of: 30 })[1], 0.1135);
});

test("right first time: only answers he wrote after, his own word before Jev's", () => {
	const week = weekFrom(
		[
			run(),
			run({ corrected: 0.9 }),
			run({ corrected: 0.9, mark: "right" }),
			run({ thumb: "down" }),
			run({ replyAt: 0 }),
			run({ corrected: -1, unclear: -1 }),
			run({ answerAt: 0 as Counted["answerAt"], ending: "failed" }),
		],
		0,
		0.5,
	);
	assert.deepEqual(week.right, { yes: 2, of: 4 });
	assert.equal(week.silent, 1);
	assert.deepEqual(week.trouble, { yes: 1, of: 7 });
});

test("without a cut-off only his own word counts", () => {
	assert.deepEqual(weekFrom([run(), run({ mark: "wrong" })], 0, NO_CUTOFF).right, { yes: 0, of: 1 });
});

test("said done, then corrected", () => {
	const week = weekFrom(
		[run({ saysDone: true }), run({ saysDone: true, corrected: 0.9 }), run({ corrected: 0.9 })],
		0,
		0.5,
	);
	assert.deepEqual(week.undone, { yes: 1, of: 2 });
});

test("waits, speed, money and tokens, also by model", () => {
	const sonnet = {
		model: "sonnet",
		replies: 2,
		cost: 0.5,
		input: 0,
		cached: 0,
		kept: 0,
		output: 100,
		timedTokens: 0,
		timedMs: 0,
		firstMs: [],
	};
	const week = weekFrom(
		[run(), run({ waitMs: 4000 }), run({ waitMs: null, models: [sonnet], cost: 0.5, upkeep: 0.25, project: "" })],
		0,
		0.5,
	);
	assert.equal(week.waitMs, 3000);
	assert.equal(week.speed, 50);
	assert.equal(week.cost, 2.75);
	assert.equal(week.usualCost, 1);
	assert.equal(week.tokens, 2 * 1210 + 100);
	assert.deepEqual(
		week.models.map(({ model, runs, waitMs, speed }) => [model, runs, waitMs, speed]),
		[
			["opus", 2, 1000, 50],
			["sonnet", 1, null, 0],
		],
	);
	assert.deepEqual(
		week.projects.map(({ project, cost }) => [project, cost]),
		[
			["Shop", 2],
			["", 0.75],
		],
	);
});

test("the cut-off is the lowest at which 7 of 10 flags are right", () => {
	const got = cutoffOf([
		...times(8, { corrected: 0.8, mark: "wrong" }),
		...times(2, { corrected: 0.8, mark: "right" }),
		...times(6, { corrected: 0.4, mark: "right" }),
		...times(1, { corrected: 0.4, mark: "wrong" }),
		...times(10, { corrected: 0.1, mark: "right" }),
		...times(5, { corrected: 0.9 }),
	]);
	assert.equal(got.cutoff, 0.8);
	assert.deepEqual(got.flagged, { yes: 8, of: 10 });
	assert.deepEqual(got.found, { yes: 8, of: 9 });
	assert.equal(got.marks, 27);
});

test("a judge wrong half the time gives no number", () => {
	assert.equal(
		cutoffOf([...times(3, { corrected: 0.8, mark: "wrong" }), ...times(7, { corrected: 0.8, mark: "right" })]).cutoff,
		NO_CUTOFF,
	);
	assert.equal(cutoffOf([]).cutoff, NO_CUTOFF);
	// Two marks say nothing.
	assert.equal(cutoffOf(times(2, { corrected: 0.8, mark: "wrong" })).cutoff, NO_CUTOFF);
	// Between half and 7 of 10: the best there is, shown with how rough it is.
	assert.equal(
		cutoffOf([...times(6, { corrected: 0.8, mark: "wrong" }), ...times(4, { corrected: 0.8, mark: "right" })]).cutoff,
		0.8,
	);
});

test("expensive needs a hundred runs to compare with", () => {
	assert.deepEqual(usualFrom(times(99, {})), { cost: undefined, wait: undefined });
	const usual = usualFrom([...times(99, {}), run({ cost: 50 })]);
	assert.deepEqual(troublesOf(run({ cost: 50 }), 0.5, usual), ["expensive"]);
	assert.deepEqual(troublesOf(run(), 0.5, usual), []);
	assert.deepEqual(troublesOf(run({ thumb: "down", saysDone: true, stuck: "bash" }), 0.5, usual), [
		"down",
		"undone",
		"corrected",
		"stuck",
	]);
});

test("a wait is long only next to a hundred measured ones, and only his own", () => {
	const usual = usualFrom([...times(99, { waitMs: 2_000 }), run({ waitMs: 40_000 })]);
	assert.deepEqual(troublesOf(run({ waitMs: 40_000 }), 0.5, usual), ["slow"]);
	assert.deepEqual(troublesOf(run({ waitMs: 2_000 }), 0.5, usual), []);
	assert.deepEqual(troublesOf(run({ waitMs: null }), 0.5, usual), []);
	assert.deepEqual(troublesOf(run({ waitMs: 40_000, by: "helper" }), 0.5, usual), []);
	assert.equal(usualFrom([...times(99, { waitMs: 2_000 }), ...times(50, { waitMs: null })]).wait, undefined);
});

test("right first time counts only answers to him", () => {
	const later = { replyAt: 5, mark: "right" as const };
	const week = weekFrom([run(later), run({ ...later, by: "helper" }), run({ ...later, by: "plugin" })], 0, 0.5);
	assert.deepEqual(week.right, { yes: 1, of: 1 });
});

test("a week has seven days, one of them longer when the clocks change", () => {
	const { from, to } = weekOf(Date.UTC(2026, 9, 22), "Europe/Berlin", 0);
	const days = daysOf(from, "Europe/Berlin");
	assert.equal(days.length, 7);
	assert.equal(days[0], from);
	assert.equal((to - days[6]!) / 3_600_000, 25);
});
