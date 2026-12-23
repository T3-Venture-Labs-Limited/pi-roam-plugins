// The Journal on page stand-ins: no server, no vault. Elements are found by their data-journal-* attributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { useState } from "react";
import { messages } from "../messages.ts";
import { NOTHING_TYPED, type Typed } from "../own.ts";
import { Journal } from "../page/journal.tsx";
import { DueMark } from "../page/rail.tsx";
import { type JournalRoute, journalRoute } from "../page/route.ts";
import { timeOf } from "../page/settings-sheet.tsx";
import { together } from "../page/typed.ts";
import { NO_ANSWER } from "../store.ts";
import { DAY, openWorld, PHONE, type Seed, todayWith, type World } from "./page-stand-ins.ts";

const t = messages.in(undefined);
let world: World | undefined;
afterEach(async () => {
	const errors = world?.page.errors ?? [];
	const warnings = world?.page.warnings ?? [];
	await world?.close();
	world = undefined;
	assert.deepEqual(errors, []);
	assert.deepEqual(warnings, []);
});

function Routed({ at = "today" }: { readonly at?: JournalRoute }) {
	const [value, setValue] = useState(at);
	return <Journal route={{ value, go: setValue, replace: setValue }} />;
}

async function open(seed: Seed = {}, node: React.ReactNode = <Routed />): Promise<World> {
	world = await openWorld(seed);
	world.page.render(node);
	return world;
}

const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
/** Never hand an element to `assert.equal`: a failure would print the whole page. */
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(check: () => void): Promise<void> {
	const end = Date.now() + 3_000;
	for (;;) {
		try {
			check();
			return;
		} catch (error) {
			if (Date.now() > end) throw error;
			await sleep(5);
		}
	}
}
async function found<E extends HTMLElement = HTMLElement>(selector: string): Promise<E> {
	await until(() => assert.ok(one(selector) !== null, `nothing matches ${selector}`));
	return one<E>(selector)!;
}
const press = async (selector: string) => world!.page.user.click(await found(selector));
const step = () => one("[data-journal-step]")?.getAttribute("data-journal-step");
const at = (name: string) => until(() => assert.equal(step(), name));
const next = () => press("[data-journal-next]");
const write = async (field: string, words: string) => {
	await press(`[data-journal-field="${field}"]`);
	await world!.page.user.paste(words);
};
const option = (value: string) => press(`[data-journal-option="${value}"]`);
const typed = (more: Partial<Typed>): Typed => ({ ...NOTHING_TYPED, ...more });

describe("the morning", () => {
	it("goes a step at a time, keeps what he typed, and saves it all", async () => {
		const w = await open();
		await press("[data-journal-start=whole]");
		await at("arrive");
		await option("Tired");
		await option("Calm");
		await next();
		await at("story");
		assert.match(textOf("[data-journal-story]"), /Lamp.*One\..*Two\..*A made-up book/s);
		await press("[data-journal-another]");
		await until(() => assert.match(textOf("[data-journal-story]"), /Kite/));
		await next();
		await at("question");
		assert.equal(document.activeElement?.getAttribute("data-journal-field"), "answer");
		await write("answer", "The string.");
		await press("[data-journal-back]");
		await at("story");
		await next();
		await at("question");
		assert.equal((await found<HTMLTextAreaElement>("[data-journal-field=answer]")).value, "The string.");
		await next();
		await at("promise");
		assert.ok((await found<HTMLButtonElement>("[data-journal-next]")).hasAttribute("data-disabled"));
		// By keyboard: Enter goes to the second half, then on.
		await write("when", "I had tea");
		await w.page.user.keyboard("{Enter}");
		assert.equal(document.activeElement?.getAttribute("data-journal-field"), "what");
		await w.page.user.keyboard("call Mara{Enter}");
		await at("habits");
		await press('[data-journal-tick="Read"]');
		await until(() => assert.deepEqual(w.made("habit"), [{ day: DAY, name: "Read", done: true }]));
		await next();
		await at("done");
		assert.match(
			textOf("[data-journal-done]"),
			/When I had tea, I will call Mara\..*21:00.*Journal\/2026-12-22\.md/s,
		);
		assert.equal(w.made("finish").length, 1);
		assert.deepEqual(
			(w.made("finish")[0] as { typed: Typed }).typed,
			typed({
				step: "done",
				body: "Tired",
				mind: "Calm",
				answer: "The string.",
				when: "I had tea",
				what: "call Mara",
			}),
		);
	});

	it("needs only the promise in the short version, which comes first at the weekend", async () => {
		const w = await open({ today: { weekend: true } });
		await until(() => assert.ok(one("[data-journal-start=short]") !== null));
		const [first, second] = [...document.querySelectorAll("[data-journal-start]")].map((each) => each.textContent);
		assert.deepEqual([first, second], [t("whole"), t("short")]);
		await press("[data-journal-start=short]");
		await at("promise");
		await write("what", "rest");
		await next();
		await at("done");
		assert.equal(textOf("[data-journal-done]").includes("skip"), false);
		assert.equal((w.made("finish")[0] as { typed: Typed }).typed.short, true);
	});

	it("asks first about a promise nobody asked about, with one tap", async () => {
		const w = await open({ today: { open: { day: "2026-12-21", text: "I will call.", kept: "", block: "" } } });
		await found("[data-journal-open]");
		assert.match(textOf("[data-journal-open]"), /Monday 21 December.*I will call\./s);
		await option("partly");
		await until(() => assert.match(textOf("[data-journal-open]"), new RegExp(t("noted"))));
		assert.deepEqual(w.made("kept"), [{ day: "2026-12-21", kept: "partly", block: "" }]);
	});

	it("goes on where he stopped, also on another device", async () => {
		await open({
			today: {
				morning: {
					done: false,
					typed: typed({ step: "promise", what: "call" }),
					version: 0,
					answer: { state: "none", text: "", kept: false, seen: false },
				},
			},
		});
		await at("promise");
		assert.equal((await found<HTMLInputElement>("[data-journal-field=what]")).value, "call");
	});

	it("keeps his words when saving fails, says why, and saves on another try", async () => {
		const w = await open({ today: { habits: [] } });
		await press("[data-journal-start=short]");
		await write("what", "call");
		w.answers.finish = () => ({ kind: "failed", why: "The disk is full." });
		await next();
		await until(() => assert.match(textOf("[data-journal-problem]"), /The disk is full\./));
		assert.equal((await found<HTMLInputElement>("[data-journal-field=what]")).value, "call");
		assert.equal(textOf("[data-journal-next]"), t("tryAgain"));
		delete w.answers.finish;
		await next();
		await at("done");
	});

	it("takes a tick back when the note can't be written", async () => {
		const w = await open({
			today: {
				morning: {
					done: false,
					typed: typed({ step: "habits" }),
					version: 0,
					answer: { state: "none", text: "", kept: false, seen: false },
				},
			},
		});
		w.answers.habit = () => ({ kind: "failed", why: "No." });
		await press('[data-journal-tick="Read"]');
		await until(() => assert.ok(document.querySelector("[role=alert]")?.textContent?.includes("No.")));
		assert.equal((await found('[data-journal-tick="Read"]')).getAttribute("aria-pressed"), "false");
	});

	it("shows what is in the note already, and lets him add to it", async () => {
		await open({
			today: {
				morning: {
					done: true,
					typed: null,
					version: 0,
					answer: { state: "none", text: "", kept: false, seen: false },
				},
			},
		});
		await at("done");
		assert.ok(textOf("[data-journal-done]").includes(t("already")));
		await press("[data-journal-again]");
		await at("arrive");
	});

	it("isn't taken away when the clock comes to the evening while he writes", async () => {
		const w = await open();
		await press("[data-journal-start=short]");
		await write("what", "call");
		w.change({ slot: "evening" });
		await sleep(50);
		assert.equal(step(), "promise");
		assert.equal((await found<HTMLInputElement>("[data-journal-field=what]")).value, "call");
	});
});

describe("the evening", () => {
	const evening: Seed = {
		today: { slot: "evening", promise: { day: DAY, text: "I will call.", kept: "", block: "" } },
	};

	it("is a few taps: the promise, what got in the way, a line, the habits, an exercise", async () => {
		const w = await open({ ...evening, viewport: PHONE });
		await at("kept");
		await option("no");
		await option("The phone");
		assert.equal(textOf("[data-journal-advice]"), t("advice4"));
		await until(() =>
			assert.deepEqual(w.made("kept"), [
				{ day: DAY, kept: "no", block: "" },
				{ day: DAY, kept: "no", block: "The phone" },
			]),
		);
		await next();
		await at("line");
		await write("line", "A good day.");
		await next();
		await at("habits");
		await next();
		await at("exercise");
		await press("[data-journal-timer=start]");
		await until(() => assert.match(textOf("[data-journal-timer=runs]"), /1:00|0:59/));
		await press("[data-journal-tick=exercise]");
		await next();
		await at("done");
		const { typed: sent } = w.made("finish")[0] as { typed: Typed };
		assert.deepEqual([sent.line, sent.exercise], ["A good day.", true]);
	});

	it("begins with the line when nothing was promised, and shows Sunday's look back", async () => {
		await open({ today: { slot: "evening", look: "You wrote on five days." } });
		await at("line");
		assert.match(textOf("[data-journal-look]"), /You wrote on five days\./);
	});

	it("shows the answer once it is there, and keeps it in the note when he asks", async () => {
		const w = await open({
			today: {
				slot: "evening",
				evening: {
					done: true,
					typed: typed({ step: "done", line: "x" }),
					version: 0,
					answer: { state: "writing", text: "", kept: false, seen: false },
				},
			},
		});
		await found("[data-journal-answer=writing]");
		w.change({
			evening: {
				done: true,
				typed: typed({ step: "done", line: "x" }),
				version: 0,
				answer: { state: "ready", text: "I heard you.", kept: false, seen: false },
			},
		});
		await until(() => assert.match(textOf("[data-journal-answer=ready]"), /I heard you\./));
		await press("[data-journal-keep]");
		await until(() => assert.ok(textOf("[data-journal-answer]").includes(t("keptAnswer"))));
	});
});

describe("two devices and a bad line", () => {
	it("takes up what another device wrote, and never sends an older screen over it", async () => {
		const w = await open();
		await at("hello");
		// The phone does the whole morning while this page stands at its first screen.
		w.change({
			morning: {
				...w.state.today.value.morning,
				version: 3,
				typed: typed({ step: "question", answer: "From the phone." }),
			},
		});
		await at("question");
		assert.equal((await found<HTMLTextAreaElement>("[data-journal-field=answer]")).value, "From the phone.");
	});

	it("puts both together when both wrote", async () => {
		const w = await open({
			today: { morning: { done: false, typed: typed({ step: "question" }), version: 1, answer: NO_ANSWER } },
		});
		await write("answer", "From the laptop.");
		w.change({
			morning: {
				done: false,
				typed: typed({ step: "question", answer: "From the phone.", what: "call" }),
				version: 2,
				answer: NO_ANSWER,
			},
		});
		await until(() => assert.equal(w.state.today.value.morning.typed?.answer, "From the phone.\nFrom the laptop."));
		assert.equal(w.state.today.value.morning.typed?.what, "call");
	});

	it("keeps what couldn't be sent, says so, and sends it later, also after going to the evening and back", async () => {
		const w = await open({
			today: { morning: { done: false, typed: typed({ step: "question" }), version: 1, answer: NO_ANSWER } },
		});
		w.answers.typed = () => {
			throw invalid("args", "The line is gone.");
		};
		await write("answer", "Not lost.");
		await found("[data-journal-stuck]");
		await press("[data-journal-slot=evening]");
		await at("line");
		await press("[data-journal-slot=morning]");
		await at("question");
		assert.equal((await found<HTMLTextAreaElement>("[data-journal-field=answer]")).value, "Not lost.");
		delete w.answers.typed;
		await sleep(4_200);
		await until(() => assert.equal(w.state.today.value.morning.typed?.answer, "Not lost."));
		await until(() => assert.ok(one("[data-journal-stuck]") === null));
	});

	it("merges field by field", () => {
		const base = typed({ answer: "a", what: "x" });
		assert.deepEqual(together(base, { ...base, what: "mine" }, { ...base, answer: "theirs" }), {
			...base,
			answer: "theirs",
			what: "mine",
		});
		assert.equal(together(base, { ...base, answer: "a b" }, { ...base, answer: "a b c" }).answer, "a b c");
	});
});

describe("past the end of the day", () => {
	const yesterday = todayWith({
		day: "2026-12-21",
		slot: "evening",
		evening: { done: false, typed: typed({ step: "line", line: "Half a" }), version: 2, answer: NO_ANSWER },
	});

	it("stays on the evening he is writing when the day turns", async () => {
		const w = await open({ today: yesterday });
		await at("line");
		w.state.before.set(yesterday);
		w.change(todayWith({}));
		await sleep(50);
		assert.equal(textOf("[data-journal-day]"), "Monday 21 December");
		assert.equal((await found<HTMLTextAreaElement>("[data-journal-field=line]")).value, "Half a");
	});

	it("offers an unfinished evening the next morning: to go on, or to leave it", async () => {
		const w = await open({ before: yesterday });
		await at("hello");
		assert.match(textOf("[data-journal-unfinished]"), /the evening of Monday 21 December/);
		await press("[data-journal-go-on]");
		await at("line");
		await press("[data-journal-to-today]");
		await at("hello");
		await press("[data-journal-leave]");
		await until(() => assert.ok(one("[data-journal-unfinished]") === null));
		assert.deepEqual(w.made("leave"), [{ day: "2026-12-21", slot: "evening" }]);
	});

	it("shows an answer he hasn't seen the next morning, once", async () => {
		const w = await open({ today: { said: { day: "2026-12-21", slot: "evening", text: "I heard you." } } });
		assert.match((await found("[data-journal-said]")).textContent!, /Monday 21 December.*I heard you\./);
		await until(() => assert.deepEqual(w.made("seen"), [{ day: "2026-12-21", slot: "evening" }]));
	});

	it("goes to the evening by itself once the morning is done", async () => {
		const w = await open({
			today: {
				morning: { done: true, typed: typed({ step: "done", what: "call" }), version: 1, answer: NO_ANSWER },
			},
		});
		await at("done");
		w.change({ slot: "evening", promise: { day: DAY, text: "I will call.", kept: "", block: "" } });
		await at("kept");
	});
});

describe("the Board", () => {
	it("tells done, not ticked and nothing written apart, and ticks today", async () => {
		const w = await open({}, <Routed at="board" />);
		const row = await found('[data-journal-habit="Water the plants"]');
		const kinds = [...row.querySelectorAll("[data-is]")].map((cell) => cell.getAttribute("data-is"));
		assert.equal(kinds.length, 30);
		assert.deepEqual([...new Set(kinds)].sort(), ["done", "notTicked", "nothing", "today"]);
		await press('[data-journal-today="Water the plants"]');
		await until(() => assert.deepEqual(w.made("habit"), [{ day: DAY, name: "Water the plants", done: true }]));
	});

	it("lets him answer an old promise, and shows patterns with their numbers", async () => {
		const w = await open({}, <Routed at="board" />);
		await press('[data-journal-promise="2026-12-21"] [data-journal-option=yes]');
		await until(() => assert.deepEqual(w.made("kept"), [{ day: "2026-12-21", kept: "yes", block: "" }]));
		assert.match(
			textOf("[data-journal-pattern=pair]"),
			/On days with “.+” you also ticked “.+” \d+ of \d+ times\. On the other days it was \d+ of \d+\./,
		);
		assert.match(textOf("[data-journal-pattern=promises]"), /You kept \d+ of your last \d+ promises/);
	});

	it("is calm with nothing in it", async () => {
		await open(
			{
				board: {
					habits: ["Water the plants"],
					days: [{ day: DAY, written: false, done: [false] }],
					promises: [],
					patterns: [],
					counted: 0,
				},
			},
			<Routed at="board" />,
		);
		await until(() => assert.ok(textOf("[data-journal]").includes(t("showsNone"))));
		assert.ok(textOf("[data-journal]").includes(t("promisesNone")));
	});
});

describe("around it", () => {
	it("marks the sidebar while a check-in waits", async () => {
		const w = await open({ due: "evening" }, <DueMark />);
		assert.equal((await found("[data-journal-due]")).getAttribute("aria-label"), t("waiting", "evening"));
		w.state.due.set("");
		await until(() => assert.ok(one("[data-journal-due]") === null));
	});

	it("shows nothing to anyone else", async () => {
		await open(
			{ owner: false, due: "evening" },
			<>
				<DueMark />
				<Routed />
			</>,
		);
		await until(() => assert.equal(textOf("[data-journal-refused]"), t("notYours")));
		assert.ok(one("[data-journal-due]") === null && one("[data-journal-story]") === null);
	});

	it("changes the reminders' times, and refuses what is no time", async () => {
		const w = await open();
		await press("[data-journal-settings]");
		const field = await found<HTMLInputElement>("[data-journal-time=morning]");
		await w.page.user.clear(field);
		await w.page.user.type(field, "8.30");
		await press("[data-journal-save-times]");
		await until(() =>
			assert.deepEqual((w.made("choose")[0] as { times: unknown }).times, { morning: "08:30", evening: "21:00" }),
		);
		assert.deepEqual(["9:05", "24:00", "9", "21.00"].map(timeOf), ["09:05", undefined, undefined, "21:00"]);
	});

	it("reads its address back", () => {
		for (const tab of ["today", "board"] as const)
			assert.equal(journalRoute.parse(journalRoute.format(tab))!.value, tab);
		assert.equal(journalRoute.parse(["board", "x"]), undefined);
	});
});
