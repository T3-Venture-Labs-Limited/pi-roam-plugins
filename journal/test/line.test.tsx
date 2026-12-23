// His words on a slow or broken line, in random order: writing, changing, going to Evening or the Board and back. More runs:
// `SEEDS=60 FROM=0 MODE=crawl` (or `slow`, `bad`) before the command.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { useState } from "react";
import type { Slot } from "../note.ts";
import { NOTHING_TYPED, type Typed } from "../own.ts";
import { Journal } from "../page/journal.tsx";
import type { JournalRoute } from "../page/route.ts";
import { openWorld, type Seed, type World } from "./page-stand-ins.ts";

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
const _write = async (f: string, words: string) => {
	await press(`[data-journal-field="${f}"]`);
	await world!.page.user.paste(words);
};
const typed = (more: Partial<Typed>): Typed => ({ ...NOTHING_TYPED, ...more });
const NONE = { state: "none", text: "", kept: false, seen: false } as const;
const value = async (f: string) => (await found<HTMLTextAreaElement>(`[data-journal-field=${f}]`)).value;

type Sent = { readonly slot: Slot; readonly typed: Typed; readonly from: number };

/** What the server does with something typed. */
const _keep = (w: World, { slot, typed, from }: Sent) => {
	const row = w.state.today.value[slot];
	if (row.version !== from) return { kind: "changed", why: "", version: row.version, typed: row.typed };
	w.change({ [slot]: { ...row, typed, version: from + 1 } });
	return { kind: "done", why: "", version: from + 1, typed };
};

const Q = { done: false, version: 0, typed: typed({ step: "question" }), answer: NONE };

// One man, one tab, a line that is slow, drops replies or fails; he writes, changes words, and goes to Evening, the Board and back.
const SEEDS = Number(process.env.SEEDS ?? 3),
	FROM = Number(process.env.FROM ?? 0),
	MODE = process.env.MODE ?? "crawl";
for (let seed = FROM; seed < FROM + SEEDS; seed++)
	it(`fuzz ${MODE} ${seed}`, async () => {
		let s = seed * 7919 + 13;
		const rnd = () => {
			s = (s * 1103515245 + 12345) & 0x7fffffff;
			return s / 0x7fffffff;
		};
		const w = await open({ today: { morning: Q } });
		await at("question");
		const log: string[] = [];
		const t0 = Date.now();
		const say = (x: string) => log.push(`${Date.now() - t0} ${x}`);
		const _line: Promise<unknown> = Promise.resolve();
		let calm = false;
		// As one WebSocket: what is sent arrives in order, and a change reaches the page just before the reply that made it.
		const server: Record<string, { version: number; typed: Typed | null }> = {
			morning: { version: 0, typed: Q.typed },
			evening: { version: 0, typed: null },
		};
		let upTo = 0,
			downTo = 0;
		const top = MODE === "slow" ? 700 : MODE === "crawl" ? 1800 : 250;
		w.answers.typed = (async (args: Sent) => {
			const lag = () => (calm ? 0 : rnd() * top);
			const fate = calm ? 1 : rnd();
			upTo = Math.max(upTo + 1, Date.now() + lag());
			await sleep(upTo - Date.now());
			if (MODE === "bad" && fate < 0.2) {
				say(`FAIL before "${args.typed.answer}" from ${args.from}`);
				throw new Error("no line");
			}
			const row = server[args.slot]!;
			const ok = row.version === args.from;
			if (ok) {
				row.version++;
				row.typed = args.typed;
			}
			const now = { ...row };
			const out = { kind: ok ? "done" : "changed", why: "", version: now.version, typed: now.typed };
			say(
				`server ${args.slot} ${out.kind} v${out.version} "${args.typed.answer}" from ${args.from} -> "${out.typed?.answer}"`,
			);
			downTo = Math.max(downTo + 1, Date.now() + lag());
			await sleep(downTo - Date.now());
			if (ok) w.change({ [args.slot]: { ...w.state.today.value[args.slot], ...now } });
			if (MODE === "bad" && fate < 0.4) {
				say("reply lost");
				throw new Error("reply lost");
			}
			return out;
		}) as never;
		let last = "";
		for (let i = 0; i < 7; i++) {
			const what = rnd();
			if (what < 0.6) {
				const field = await found<HTMLTextAreaElement>("[data-journal-field=answer]");
				const seen = field.value;
				if (seen !== last) {
					say(`SEES "${seen}" not "${last}"`);
					assert.fail(`before edit ${i}: sees "${seen}", wrote "${last}"\n${log.join("\n")}`);
				}
				last = `text ${i} ${Math.floor(rnd() * 1000)} end`;
				await w.page.user.clear(field);
				await w.page.user.paste(last);
				say(`types "${last}"`);
			} else if (what < 0.85) {
				say("evening and back");
				await press("[data-journal-slot=evening]");
				await at("line");
				await sleep(rnd() * 500);
				await press("[data-journal-slot=morning]");
				await at("question");
			} else {
				say("board and back");
				await press("[data-journal-tab=board]");
				await sleep(rnd() * 500);
				await press("[data-journal-tab=today]");
				await until(() => assert.ok(step() !== undefined));
				if (step() !== "question") {
					await press("[data-journal-slot=morning]");
					await at("question");
				}
			}
			await sleep(rnd() * 1300);
		}
		calm = true;
		await sleep(6500);
		const got = [await value("answer"), server.morning!.typed!.answer];
		assert.deepEqual(got, [last, last], log.join("\n"));
		const stored = Object.entries({ ...localStorage }).filter(
			([k, v]) => k.includes("unsent") && !v.includes('"value":null'),
		);
		assert.equal(stored.length, 0, `left in storage\n${log.join("\n")}`);
	});
