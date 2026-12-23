// The Memory page on page stand-ins: no server, no files. Elements are found by their data-memory-* attributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { useState } from "react";
import { messages } from "../messages.ts";
import { MemoryPageView } from "../page/memory.tsx";
import { MemoryButton } from "../page/rail.tsx";
import { type MemoryRoute, memoryRoute } from "../page/route.ts";
import { DONE, NOTES, noteOf, openWorld, question, type Seed, type World } from "./page-stand-ins.ts";

const t = messages.in(undefined);
let world: World | undefined;
let at: MemoryRoute;
afterEach(async () => {
	const errors = world?.page.errors ?? [];
	const warnings = world?.page.warnings ?? [];
	await world?.close();
	world = undefined;
	assert.deepEqual(errors, []);
	assert.deepEqual(warnings, []);
});

/** The page with its address kept here. */
function Routed({ start }: { readonly start: MemoryRoute }) {
	const [value, setValue] = useState(start);
	at = value;
	return <MemoryPageView route={{ value, go: setValue, replace: setValue }} />;
}

async function open(seed: Seed = {}, tab: MemoryRoute["tab"] = "wall", place = ""): Promise<World> {
	world = await openWorld(seed);
	// The test's page has no sizes, and the map draws nothing without one.
	for (const name of ["clientWidth", "clientHeight"] as const)
		Object.defineProperty(document.defaultView!.Element.prototype, name, { configurable: true, get: () => 700 });
	world.page.render(<Routed start={{ tab, at: place }} />);
	await until(() => assert.ok(document.body.textContent !== ""));
	return world;
}

const one = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
/** Never hand an element to `assert.equal`: a failure would print the whole page, gigabytes of it. */
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const gone = (selector: string) => assert.ok(one(selector) === null, `${selector} is there`);

async function until(check: () => void): Promise<void> {
	const end = Date.now() + 3_000;
	for (;;) {
		try {
			check();
			return;
		} catch (error) {
			if (Date.now() > end) throw error;
			await new Promise((done) => setTimeout(done, 5));
		}
	}
}
async function press(selector: string): Promise<void> {
	await until(() => assert.ok(one(selector) !== null, `nothing matches ${selector}`));
	await world!.page.user.click(one(selector)!);
}
async function write(selector: string, words: string): Promise<void> {
	await press(selector);
	await world!.page.user.clear(one(selector)!);
	await world!.page.user.paste(words);
}
const key = (name: string) => world!.page.user.keyboard(name);
const OVEN = {
	file: "Projects/Bakery.md",
	head: "### Oven",
	text: "The oven is a Miwe and needs forty minutes. (file, 2026-11-05)",
};
/** The number of the line that begins with `words`. */
const line = (words: string) =>
	`[data-memory-line="${all("[data-memory-line]")
		.find((row) => row.textContent?.startsWith(words))
		?.getAttribute("data-memory-line")}"]`;

describe("who sees it", () => {
	it("is the owner alone", async () => {
		await open({ owner: false });
		await until(() => assert.equal(textOf("[data-memory-refused]"), t("notYours")));
		world!.page.render(<MemoryButton />);
		gone("[data-memory-rail]");
	});

	it("has a button with how many wait, and none when nothing does", async () => {
		world = await openWorld({ questions: [question("a"), question("b")] });
		world.page.render(<MemoryButton />);
		await until(() => assert.equal(textOf("[data-memory-rail]"), "Memory2"));
		await world.close();
		world = await openWorld();
		world.page.render(<MemoryButton />);
		await until(() => assert.equal(textOf("[data-memory-rail]"), "Memory"));
	});

	it("says why the notes can't be read", async () => {
		await open({ notes: [], problem: "There is no folder /x." });
		await until(() => assert.match(textOf("[data-memory-problem]"), /There is no folder \/x\./));
	});
});

describe("the Wall", () => {
	it("has a block for each line, the notes in order, and opens the note of a block", async () => {
		await open();
		await until(() => assert.equal(all("[data-block]").length, 10));
		assert.deepEqual(
			all("[data-memory-note]").map((row) => row.getAttribute("data-memory-note")),
			["About me", "Bakery", "Tea shop", "People and things"],
		);
		assert.equal(textOf("[data-memory-open] h2"), "About me");
		const block = one('[data-memory-note="Bakery"] [data-block]:nth-child(2)')!;
		await world!.page.user.hover(block);
		assert.match(textOf("[data-memory-tip]"), /The oven is a Miwe.*Bakery, file/);
		await world!.page.user.click(block);
		await until(() => assert.equal(textOf("[data-memory-open] h2"), "Bakery"));
		assert.match(textOf("[data-memory-line][data-at]"), /^The oven is a Miwe/);
		assert.deepEqual(at, { tab: "wall", at: "bakery" });
	});

	it("changes, forgets and adds a line, each with Undo", async () => {
		await open({}, "wall", "bakery");
		await until(() => assert.ok(one("[data-memory-open]") !== null));
		await press(`${line("The oven")} [data-memory-change]`);
		await write("[data-memory-text]", "The oven is a Wachtel.");
		await press("[data-memory-save]");
		await until(() => assert.deepEqual(world!.made("change"), [{ ...OVEN, to: "The oven is a Wachtel." }]));
		await until(() => gone("[data-memory-text]"));
		await press("[data-memory-said-undo]");
		await until(() => assert.deepEqual(world!.made("undo"), [{ change: "c1" }]));
		await until(() => assert.equal(textOf("[data-memory-said]"), t("saidBack")));
		await press(`${line("The oven")} [data-memory-forget]`);
		await until(() => assert.deepEqual(world!.made("forget"), [OVEN]));
		await press("[data-memory-add]");
		await write("[data-memory-text]", "Closed on Mondays.");
		await world!.page.user.selectOptions(one("[data-memory-where]")!, "## Always");
		await press("[data-memory-save]");
		await until(() =>
			assert.deepEqual(world!.made("add"), [
				{ file: "Projects/Bakery.md", head: "## Always", text: "Closed on Mondays." },
			]),
		);
	});

	it("keeps what he typed when it can't be saved, and says why", async () => {
		await open({}, "wall", "bakery");
		world!.answers.change = { kind: "full", why: "Bakery", change: "" };
		await until(() => assert.ok(one("[data-memory-open]") !== null));
		await press(`${line("The oven")} [data-memory-change]`);
		await write("[data-memory-text]", "Longer");
		await key("{Control>}{Enter}{/Control}");
		await until(() => assert.equal(textOf("[data-memory-said]"), t("notFull", "Bakery")));
		assert.equal(one<HTMLTextAreaElement>("[data-memory-text]")!.value, "Longer");
		gone("[data-memory-said-undo]");
		await key("{Escape}");
		await until(() => gone("[data-memory-text]"));
	});

	it("shows what he was typing when the line changes under it", async () => {
		await open({}, "wall", "bakery");
		await until(() => assert.ok(one("[data-memory-open]") !== null));
		await press(`${line("The oven")} [data-memory-change]`);
		await write("[data-memory-text]", "My own words");
		world!.notes.set(
			NOTES.map((note) => ({
				...note,
				lines: note.lines.map((each) => ({ ...each, text: each.text.replace("forty", "fifty") })),
			})),
		);
		await until(() => assert.equal(textOf("[data-memory-said]"), t("lostLine", "My own words")));
		gone("[data-memory-text]");
	});

	it("says how full a note is, and opens it in Obsidian", async () => {
		const full = noteOf("About me.md", `- ${"x".repeat(2_900)} (you, 2026-12-01)`, 3_000);
		await open({ notes: [full] });
		await until(() => assert.equal(textOf("[data-memory-fill]"), t("almostFull")));
		assert.equal(
			one("[data-memory-obsidian]")!.getAttribute("href"),
			"obsidian://open?vault=my%20vault&file=Memory%2FAbout%20me",
		);
		world!.notes.set([{ ...full, used: 3_100 }]);
		await until(() => assert.equal(textOf("[data-memory-fill]"), t("tooLong")));
	});
});

describe("the box at the top", () => {
	it("finds lines, and shows what a message would get as if written in that project", async () => {
		await open({}, "wall", "bakery");
		await write("[data-memory-find]", "MIWE");
		await until(() => assert.equal(textOf("[data-memory-found] mark"), "Miwe"));
		assert.equal(all('[data-mark="hit"]').length, 1);
		world!.answers.tryOut = {
			lines: [
				{
					file: "People and things.md",
					head: "## People",
					text: "**Peter** (person): repairs the espresso machine. (you, 2026-11-12)",
				},
				OVEN,
			],
			why: "",
		};
		await write("[data-memory-find]", "who repairs the oven");
		await key("{Enter}");
		await until(() =>
			assert.match(textOf("[data-memory-readout]"), /^2 lines would be added.*every Bakery chat gets/),
		);
		assert.deepEqual(world!.made("tryOut"), [{ text: "who repairs the oven", note: "Bakery" }]);
		assert.deepEqual(
			all("[data-memory-found] [data-memory-line]").map((row) => row.textContent?.slice(0, 6)),
			["Peter ", "The ov"],
		);
		assert.equal(all('[data-mark="always"]').length, 3, "About me and the project's own");
		await press("[data-memory-clear]");
		await until(() => gone("[data-mark]"));
		world!.answers.tryOut = { lines: [], why: "Jev is asleep." };
		await write("[data-memory-find]", "who repairs the oven");
		await press("[data-memory-try]");
		await until(() => assert.equal(textOf("[data-memory-readout]"), t("cantTry", "Jev is asleep.")));
	});
});

describe("the Map", () => {
	it("shows each project, and who is connected to what is pressed, with the lines of every note", async () => {
		await open({}, "map");
		await until(() => assert.ok(one('[data-memory-spot="bakery"]') !== null));
		await press('[data-memory-spot="wilma"]');
		await until(() => assert.equal(textOf("[data-memory-panel] h2"), "Wilma"));
		assert.deepEqual(at, { tab: "map", at: "wilma" });
		assert.deepEqual(
			all("[data-memory-spot]")
				.map((spot) => spot.getAttribute("data-memory-spot"))
				.sort(),
			["tea-shop", "wilma"],
		);
		assert.deepEqual(
			all("[data-memory-panel] [data-memory-line]").map((row) => row.textContent?.slice(0, 20)),
			["Wilma (person): bake", "Wilma helps on Sunda"],
		);
		await press("[data-memory-whole]");
		await until(() => assert.equal(textOf("[data-memory-panel] h2"), t("world")));
	});

	it("leads there from a name in a line", async () => {
		await open({}, "wall", "tea-shop");
		await press('[data-memory-name="wilma"]');
		await until(() => assert.equal(textOf("[data-memory-panel] h2"), "Wilma"));
	});
});

describe("the Timeline", () => {
	const change = { id: "c9", at: Date.now(), note: "Bakery", by: "outside", lines: 1 } as const;

	it("has the newest first, each change with Undo, and a line without a date last", async () => {
		await open(
			{ changes: [{ ...change, before: "The oven is new. (you, 2026-11-01)", after: OVEN.text }] },
			"timeline",
		);
		await until(() => assert.equal(all("[data-memory-changed]").length, 1));
		assert.match(textOf("[data-memory-changed]"), /The oven is new\.The oven is a Miwe.*outside/);
		assert.equal(all("[data-memory-event]").filter((row) => row.textContent?.includes("Miwe")).length, 0);
		const days = all("[data-memory-day]").map((day) => day.getAttribute("data-memory-day")!);
		assert.deepEqual(days, days.toSorted().toReversed());
		await press('[data-memory-undo="c9"]');
		await until(() => assert.deepEqual(world!.made("undo"), [{ change: "c9" }]));
		await press("[data-memory-further]");
		await until(() => assert.equal(all("[data-memory-day]").at(-1)!.getAttribute("data-memory-day"), ""));
	});

	it("asks about old lines, the oldest first, and shows one note", async () => {
		await open({}, "timeline");
		await press('[data-memory-only="bakery"]');
		await until(() => assert.equal(all("[data-memory-event]").length, 3));
		await press("[data-memory-old]");
		await press("[data-memory-still]");
		const [first] = world!.made("confirm") as [{ text: string }];
		assert.match(first.text, /2026-11-05|2026-12/);
	});
});

describe("To settle", () => {
	const two = () => open({ questions: [question("a"), question("b", { use: 1 })] }, "settle");

	it("settles with a press or a key, and goes to the next", async () => {
		await two();
		await until(() => assert.equal(textOf("[data-memory-question] h2"), "Question a"));
		await press("[data-memory-tab=settle]");
		await key("{ArrowDown}");
		await until(() => assert.equal(textOf("[data-memory-question] h2"), "Question b"));
		await key("2");
		await until(() => assert.deepEqual(world!.made("settle"), [{ question: "b", pick: "second", text: "" }]));
		await until(() => assert.equal(textOf("[data-memory-said]").startsWith(t("saidKept")), true));
		await until(() => assert.equal(textOf("[data-memory-question] h2"), "Question a"));
		await press("[data-memory-side='1']");
		await until(() => assert.ok(one("[data-memory-settled]") !== null));
	});

	it("takes his own answer, where 1 and 2 are letters, and puts one aside", async () => {
		await two();
		await press("[data-memory-own]");
		await press("[data-memory-text]");
		await key("12 at most");
		// On a button of the field a number does nothing either.
		one("[data-memory-save]")!.focus();
		await key("1");
		assert.deepEqual(world!.made("settle"), []);
		await press("[data-memory-save]");
		await until(() => assert.deepEqual(world!.made("settle"), [{ question: "a", pick: "own", text: "12 at most" }]));
	});

	it("puts one aside: it comes last", async () => {
		await two();
		await press("[data-memory-later]");
		await until(() => assert.equal(textOf("[data-memory-question] h2"), "Question b"));
		assert.deepEqual(
			all("[data-memory-pick]").map((row) => row.getAttribute("data-memory-pick")),
			["Question b", "Question a"],
		);
	});

	it("opens from a line that waits", async () => {
		await open({ questions: [question("a"), question("b", { line: "The oven" })] }, "wall", "bakery");
		await press("[data-memory-settle]");
		await until(() => assert.equal(textOf("[data-memory-question] h2"), "Question b"));
		assert.deepEqual(at, { tab: "settle", at: "b" });
	});
});

it("reads its address, and sends anything else to the start", () => {
	for (const value of [
		{ tab: "wall", at: "" },
		{ tab: "map", at: "bakery-2" },
		{ tab: "settle", at: "aB_-9" },
	] as const)
		assert.deepEqual(memoryRoute.parse(memoryRoute.format(value)), { value, inner: [] });
	assert.ok(memoryRoute.parse(["nowhere"]) === undefined);
	assert.ok(memoryRoute.parse(["map", "a", "b"]) === undefined);
	assert.equal(DONE.kind, "done");
	assert.equal(NOTES.length, 4);
});
