// What the second review found about losing or doubling his words between devices, visits and bad lines.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { useState } from "react";
import type { Slot } from "../note.ts";
import { NOTHING_TYPED, type Typed } from "../own.ts";
import { Journal } from "../page/journal.tsx";
import type { JournalRoute } from "../page/route.ts";
import { DAY, openWorld, type Seed, type World } from "./page-stand-ins.ts";

let world: World | undefined;
afterEach(async () => {
	await world?.close();
	world = undefined;
});
function Routed({ at = "today" }: { readonly at?: JournalRoute }) {
	const [value, setValue] = useState(at);
	return <Journal route={{ value, go: setValue, replace: setValue }} />;
}
async function open(seed: Seed = {}) {
	world = await openWorld(seed);
	world.page.render(<Routed />);
	return world;
}
const one = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector<E>(s);
const _textOf = (s: string) => one(s)?.textContent ?? "";
const sleep = (ms: number) => new Promise((d) => setTimeout(d, ms));
async function until(check: () => void) {
	const end = Date.now() + 3000;
	for (;;) {
		try {
			check();
			return;
		} catch (e) {
			if (Date.now() > end) throw e;
			await sleep(5);
		}
	}
}
async function found<E extends HTMLElement = HTMLElement>(s: string) {
	await until(() => assert.ok(one(s) !== null, `nothing matches ${s}`));
	return one<E>(s)!;
}
const press = async (s: string) => world!.page.user.click(await found(s));
const step = () => one("[data-journal-step]")?.getAttribute("data-journal-step");
const at = (n: string) => until(() => assert.equal(step(), n));
const write = async (f: string, words: string) => {
	await press(`[data-journal-field="${f}"]`);
	await world!.page.user.paste(words);
};
const typed = (more: Partial<Typed>): Typed => ({ ...NOTHING_TYPED, ...more });
const NONE = { state: "none", text: "", kept: false, seen: false } as const;
const value = async (f: string) => (await found<HTMLTextAreaElement>(`[data-journal-field=${f}]`)).value;

type Sent = { readonly slot: Slot; readonly typed: Typed; readonly from: number };

/** What the server does with something typed. */
const keep = (w: World, { slot, typed, from }: Sent) => {
	const row = w.state.today.value[slot];
	if (row.version !== from) return { kind: "changed", why: "", version: row.version, typed: row.typed };
	w.change({ [slot]: { ...row, typed, version: from + 1 } });
	return { kind: "done", why: "", version: from + 1, typed };
};

const Q = { done: false, version: 0, typed: typed({ step: "question" }), answer: NONE };
const _sent = (w: World) => (w.made("typed") as { typed: Typed }[]).map((e) => e.typed.answer);
it("after two devices' words were put together, leaving and coming back keeps both", async () => {
	const w = await open({ today: { morning: Q } });
	await at("question");
	await write("answer", "LAPTOP");
	// the phone was first
	w.change({ morning: { ...Q, version: 5, typed: typed({ step: "question", answer: "PHONE" }) } });
	await sleep(1500);
	assert.equal(w.state.today.value.morning.typed!.answer, "PHONE\nLAPTOP", "put together on the server");
	await press("[data-journal-slot=evening]");
	await at("line");
	await press("[data-journal-slot=morning]");
	await at("question");
	await sleep(900);
	assert.equal(w.state.today.value.morning.typed!.answer, "PHONE\nLAPTOP", "on the server after coming back");
});
it("a send that arrived but whose answer was lost doesn't double his words", async () => {
	const w = await open({ today: { morning: Q } });
	await at("question");
	let first = true;
	w.answers.typed = (args: Sent) => {
		const out = keep(w, args);
		if (first) {
			first = false;
			throw new Error("the line dropped");
		}
		return out;
	};
	await write("answer", "I went home");
	await sleep(700);
	const field = await found<HTMLTextAreaElement>("[data-journal-field=answer]");
	await w.page.user.clear(field);
	await w.page.user.type(field, "I ran home");
	await sleep(1500);
	assert.equal(await value("answer"), "I ran home");
});
it("leaving and returning on a slow line, then changing a word, doesn't double his words", async () => {
	const w = await open({ today: { morning: Q } });
	await at("question");
	w.answers.typed = async (args: Sent) => {
		await sleep(500);
		return keep(w, args);
	};
	await write("answer", "I went home");
	await press("[data-journal-slot=evening]");
	await at("line");
	await press("[data-journal-slot=morning]");
	await at("question");
	const field = await found<HTMLTextAreaElement>("[data-journal-field=answer]");
	await w.page.user.clear(field);
	await w.page.user.type(field, "I ran home");
	await sleep(3500);
	assert.equal(await value("answer"), "I ran home");
	assert.equal(w.state.today.value.morning.typed!.answer, "I ran home");
});
it("words kept in the browser on another day are sent when the page is opened again", async () => {
	const w = await open({ today: { slot: "evening" } });
	await at("line");
	w.answers.typed = () => {
		throw new Error("offline");
	};
	await write("line", "LATE LINE");
	await sleep(50);
	const storage = { ...localStorage } as Record<string, string>;
	await w.close();
	world = await openWorld({ storage, today: { day: "2026-12-23", slot: "morning" } } as never);
	world.page.render(<Routed />);
	await found("[data-journal-start=short]");
	await sleep(1500);
	assert.ok(
		world.made("typed").length > 0 || document.body.textContent!.includes("22 December"),
		"nothing is sent and nothing is said",
	);
});
it("finishing while a send is out ends finished, and says so", async () => {
	const w = await open({ today: { habits: [], morning: { ...Q, typed: typed({ step: "promise", short: true }) } } });
	await at("promise");
	w.answers.typed = async (args: Sent) => {
		await sleep(300);
		return keep(w, args);
	};
	await write("what", "call");
	await sleep(700);
	await w.page.user.type(await found("[data-journal-field=what]"), " Mara");
	await press("[data-journal-next]");
	await at("done");
	await sleep(1500);
	assert.equal(step(), "done");
	assert.equal(w.state.today.value.morning.typed!.step, "done");
	assert.equal(w.state.today.value.morning.typed!.what, "call Mara");
	assert.equal(w.made("finish").length <= 3, true);
});
it("the finished evening of the day before says it is saved", async () => {
	const y = {
		...(await import("./page-stand-ins.ts")).todayWith({
			slot: "evening",
			habits: [],
			exercise: null,
			evening: { ...Q, version: 2, typed: typed({ step: "line", line: "LATE" }) },
		}),
	};
	const w = await open({ before: y, today: { day: "2026-12-23" } });
	w.answers.finish = (args: Sent) => {
		w.state.before.set(null);
		return { kind: "done", why: "", version: args.from + 1, typed: args.typed };
	};
	await press("[data-journal-go-on]");
	await at("line");
	await press("[data-journal-next]");
	await sleep(200);
	assert.match(document.body.textContent!, /Saved in Journal\/2026-12-22/);
});
it("an answer that comes while nobody looks isn't taken for seen", async () => {
	const w = await open({
		today: {
			slot: "evening",
			evening: {
				done: true,
				version: 1,
				typed: typed({ line: "x", step: "done" }),
				answer: { state: "writing", text: "", kept: false, seen: false },
			},
		},
	});
	await at("done");
	Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
	Object.defineProperty(document, "hidden", { value: true, configurable: true });
	w.change({
		evening: {
			...w.state.today.value.evening,
			answer: { state: "ready", text: "I heard you.", kept: false, seen: false },
		},
	});
	await sleep(200);
	assert.equal(w.made("seen").length, 0);
});
it("a promise line he extended: two taps leave one line of the journal's", async () => {
	const { withKept } = await import("../note.ts");
	const w = await open({
		today: {
			slot: "evening",
			promise: { day: DAY, text: "I will call.", kept: "no", block: "Low energy. MY OWN WORDS" },
		},
	});
	await at("kept");
	await press("[data-journal-option=partly]");
	await press("[data-journal-option=no]");
	await sleep(50);
	let note = "## Journal\n\n### Evening\n\n- Promise kept: no. In the way: Low energy. MY OWN WORDS.\n";
	for (const { kept, block } of w.made("kept") as { kept: "yes" | "partly" | "no"; block: string }[])
		note = withKept(note, kept, block);
	assert.equal(note.split("MY OWN WORDS").length - 1, 1, note);
});

it("a phone's finished words stay in the note after the laptop merged, left, returned and finished", async () => {
	const w = await open({ today: { habits: [], morning: { ...Q, typed: typed({ step: "promise", what: "rest" }) } } });
	await at("promise");
	await press("[data-journal-back]");
	await at("question");
	await sleep(700);
	await write("answer", "LAPTOP");
	const v = w.state.today.value.morning.version;
	w.change({
		morning: { ...Q, done: true, version: v + 3, typed: typed({ step: "done", answer: "PHONE", what: "rest" }) },
	});
	await sleep(900);
	await press("[data-journal-slot=evening]");
	await at("line");
	await press("[data-journal-slot=morning]");
	await at("question");
	await press("[data-journal-next]");
	await at("promise");
	await press("[data-journal-next]");
	await at("done");
	assert.match((w.made("finish").at(-1) as { typed: Typed }).typed.answer, /PHONE/);
});
