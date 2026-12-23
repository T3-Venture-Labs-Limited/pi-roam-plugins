// What becomes of a wish to remember: which note and heading, what it touches, and the words an agent gets when it can't be.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { FAKES } from "../env.ts";
import { MemoryDesk, type Shown, today } from "../memory-desk.ts";
import { NotesReader } from "../notes.ts";
import { forget, type Hands, remember, type Wish } from "../remembering.ts";
import { ABOUT, BAKERY, type Home, madeUpHome, PEOPLE } from "./fakes.ts";

let home: Home;
let shown: Shown;
let desk: MemoryDesk;
/** How much each line is touched, by its beginning. */
let sure: Record<string, number> | undefined;
let asked: number;
const quiet = process.env[FAKES.quiet];
beforeEach(async () => {
	process.env[FAKES.quiet] = "-1000";
	home = await madeUpHome();
	sure = {};
	asked = 0;
	desk = new MemoryDesk(join(home.dir, "data"), (now) => {
		shown = now;
	});
	await desk.refresh();
});
afterEach(async () => {
	if (quiet === undefined) delete process.env[FAKES.quiet];
	else process.env[FAKES.quiet] = quiet;
	await home.close();
});
const hands = (): Hands => ({
	notes: shown.notes,
	add: (line) => desk.add(line, "chat"),
	change: ({ to, ...line }) => desk.change(line, to, "chat"),
	confirm: (line) => desk.confirm(line, "chat"),
	forget: (line) => desk.forget(line, "chat"),
	touching: async (_text, lines) => {
		asked++;
		const known = sure;
		if (known === undefined) return undefined;
		return lines.map((line) => known[Object.keys(known).find((each) => line.startsWith(each)) ?? ""] ?? 0.02);
	},
});
const wish = (text: string, more: Partial<Wish> = {}, project = "Bakery") =>
	remember({ text, note: "", always: false, replaces: "", beside: false, ...more }, project, hands());
const read = (file: string) => readFileSync(join(home.dir, "vault/Memory", file), "utf8");
const bakery = () => read("Projects/Bakery.md");
const me = () => `(you, ${today()})`;

it("puts a line in the project's note among its like, and says on the Timeline that it was said in a chat", async () => {
	sure = { "The oven is a Miwe": 0.3 };
	const saved = await wish("- Rolls bake in twelve minutes. (you, 2020-01-01)");
	assert.deepEqual(saved, {
		kind: "saved",
		note: "Bakery",
		line: "Rolls bake in twelve minutes.",
		replaced: "",
		also: [],
		unchecked: false,
	});
	assert.match(bakery(), /### Oven\n(?:- .*\n){2}- Rolls bake in twelve minutes\. \(you, /);
	assert.deepEqual(
		shown.changes.map(({ by, after }) => [by, after]),
		[["chat", "Rolls bake in twelve minutes."]],
	);
	assert.equal((await desk.undo(shown.changes[0]!.id)).kind, "done");
	assert.equal(bakery(), BAKERY);
	await wish("Closed on Mondays.", { always: true });
	assert.match(bakery(), /## Always\n- The bakery opens at seven\. \(you, 2026-12-01\)\n- Closed on Mondays\./);
	await wish("Call him Sam.", { note: "about me", always: true });
	assert.equal(read("About me.md"), `${ABOUT}- Call him Sam. ${me()}\n`);
});

it("makes the part every chat gets when a note has none", async () => {
	home.write("vault/Memory/Projects/Tea.md", "## Details\n- Kettle. (you, 2026-12-01)\n");
	await desk.refresh();
	await wish("Loose tea only.", { always: true }, "Tea");
	assert.match(read("Projects/Tea.md"), /\n## Always\n- Loose tea only\. \(you, /);
	assert.equal(shown.notes.find(({ title }) => title === "Tea")!.lines.at(-1)!.always, true);
});

it("saves nothing beside a line it touches until the agent says how they go together", async () => {
	sure = { "Invoices for flour": 0.9, "The oven": 0.44, "**Wilma**": 0.5 };
	const text = "Flour is paid in cash.";
	assert.deepEqual(await wish(text), {
		kind: "touches",
		lines: [
			"Invoices for flour go to the new account. (you, 2026-12-10) [Bakery]",
			"**Wilma** (person): bakes the sourdough at the bakery. (you, 2026-11-11) [People and things]",
		],
	});
	assert.equal(bakery(), BAKERY);
	const saved = await wish(text, { replaces: "invoices for flour go to the new account." });
	assert.equal(saved.kind === "saved" && saved.replaced, "Invoices for flour go to the new account.");
	assert.ok(bakery().includes(`- ${text} ${me()}\n`));
	assert.ok(bakery().includes(`- Until ${today()}: Invoices for flour go to the new account. (you, 2026-12-10)\n`));
	sure = { "**Wilma**": 0.9 };
	assert.equal((await wish("Wilma is ill.", { note: "People and things", beside: true })).kind, "saved");
	assert.ok(read("People and things.md").startsWith(PEOPLE.slice(0, PEOPLE.indexOf("- **Wilma**"))));
});

it("replaces a line of another note where it stands, and takes the same words as still true", async () => {
	const line = "**Peter** (person): repairs the espresso machine. (you, 2026-11-12) [People and things]";
	const saved = await wish("**Peter** (person): has retired.", { replaces: line });
	assert.equal(saved.kind === "saved" && saved.note, "People and things");
	assert.ok(bakery() === BAKERY);
	asked = 0;
	assert.equal((await wish("the bakery opens at seven.")).kind, "saved");
	assert.equal(asked, 0);
	assert.equal(bakery(), BAKERY.replace("opens at seven. (you, 2026-12-01)", `opens at seven. ${me()}`));
});

it("says what is wrong, and with what it could work", async () => {
	const refusal = async (of: ReturnType<typeof wish>) => {
		const answer = await of;
		assert.equal(answer.kind, "refused");
		return answer.kind === "refused" ? answer : { why: "", lines: [] };
	};
	assert.deepEqual((await refusal(wish("Something.", {}, ""))).lines, ["About me", "People and things", "Bakery"]);
	assert.match((await refusal(wish("Something.", { note: "Cheese" }))).why, /no note "Cheese"/);
	assert.match((await refusal(wish("New.", { replaces: "Not a line at all" }))).why, /No remembered line/);
	assert.match((await refusal(wish("- "))).why, /nothing in it/);
	assert.match((await refusal(forget("Nothing like it", hands()))).why, /No remembered line/);
	home.write(
		"vault/Memory/Projects/Bakery.md",
		BAKERY.replace("- The bakery opens", `- ${"x".repeat(2_440)}\n- The bakery opens`),
	);
	await desk.refresh();
	const full = await refusal(wish("Closed on Mondays and Tuesdays.", { always: true }));
	assert.match(full.why, /Bakery is full/);
	assert.equal(full.lines.length, 2);
	assert.equal((await wish("Closed on Mondays and Tuesdays.")).kind, "saved", "the other part has room");
});

it("saves without Jev, and says that nobody looked", async () => {
	sure = undefined;
	const saved = await wish("Closed on Mondays.");
	assert.equal(saved.kind === "saved" && saved.unchecked, true);
});

it("touches only a line given word for word, and shows which may be meant", async () => {
	const refusal = async (of: ReturnType<typeof forget>) => {
		const answer = await of;
		assert.equal(answer.kind, "refused");
		return answer.kind === "refused" ? answer.lines : [];
	};
	const oven = "The oven is a Miwe and needs forty minutes. (file, 2026-11-05) [Bakery]";
	assert.deepEqual(await refusal(forget("The oven is a Miwe", hands())), [oven]);
	sure = { "The oven": 0.8 };
	assert.deepEqual(await refusal(forget("that thing about the baking times", hands())), [oven]);
	assert.deepEqual(await refusal(wish("New.", { replaces: "The oven" })), [oven]);
	assert.equal(bakery(), BAKERY);
	assert.deepEqual(await forget(oven, hands()), {
		kind: "forgotten",
		note: "Bakery",
		line: "The oven is a Miwe and needs forty minutes.",
	});
	assert.doesNotMatch(bakery(), /Miwe/);
});

it("tells the same line in two notes apart, also without who said it", async () => {
	home.write("vault/Memory/Projects/Tea.md", "## Details\n- Closed in May.\n- Bring [tea]\n");
	home.write("vault/Memory/Projects/Bakery.md", `${BAKERY}\n## More\n- Closed in May.\n`);
	await desk.refresh();
	const two = await forget("Closed in May.", hands());
	assert.deepEqual(two.kind === "refused" && two.lines, ["Closed in May. [Bakery]", "Closed in May. [Tea]"]);
	assert.equal((await forget("Closed in May. [Tea]", hands())).kind, "forgotten");
	assert.equal((await forget("Bring [tea]", hands())).kind, "forgotten");
	assert.match(bakery(), /Closed in May/);
	const saved = await wish("Closed in June.", { replaces: "Closed in May." });
	assert.equal(saved.kind === "saved" && saved.note, "Bakery");
});

it("says which other old lines are about the same when one is replaced", async () => {
	sure = { "The oven": 0.9, Invoices: 0.8 };
	const saved = await wish("Everything is new.", { replaces: "The oven is a Miwe and needs forty minutes." });
	assert.deepEqual(saved.kind === "saved" && saved.also, [
		"Invoices for flour go to the new account. (you, 2026-12-10) [Bakery]",
	]);
});

it("keeps a note while Obsidian has emptied it to write it", async () => {
	const reader = new NotesReader();
	const dir = join(home.dir, "vault/Memory");
	const lines = async () => (await reader.read(dir)).notes.find(({ kind }) => kind === "about")!.lines.length;
	assert.equal(await lines(), 2);
	writeFileSync(join(dir, "About me.md"), "");
	assert.equal(await lines(), 2);
});
