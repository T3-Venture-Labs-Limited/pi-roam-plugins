// The notes as he changes them on the page: what is in the files after each press and after its Undo, changes somebody else
// makes meanwhile, and what waits for his answer.
import assert from "node:assert/strict";
import {
	chmodSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { FAKES } from "../env.ts";
import { MemoryDesk, type Shown, today } from "../memory-desk.ts";
import type { Outcome } from "../own.ts";
import { questionsIn } from "../questions.ts";
import { edited, NoteWriter, reversed } from "../writing.ts";
import { ABOUT, BAKERY, type Home, madeUpHome, PEOPLE } from "./fakes.ts";

const TO_SETTLE = `---
type: memory-questions
updated: 2026-12-01
---
# To settle

## 1. Which account pays for flour
- 2026-12-10 (you): The new account.
- 2026-12-16 (file, ~/projects/bakery/plan.md): The old savings account.
- Why it isn't clear: An agent wrote the newer one.
- Note: Bakery
- Line: Invoices for flour
- **Answer:** 

## 2. How many people fit in a tasting
- 2026-12-01: Eight at most.
- 2026-12-12: Ten, if two stand.
- Why it isn't clear: Both were said.
- Note: Bakery
- **Answer:** 

## 3. Who bakes the rye
- 2026-12-01: Wilma.
- 2026-12-02: Peter.
- **Answer:** Wilma (you, 2026-12-03)
`;

let home: Home;
let shown: Shown;
let desk: MemoryDesk;
const before = process.env[FAKES.quiet];
beforeEach(async () => {
	process.env[FAKES.quiet] = "-1000";
	home = await madeUpHome();
	home.write("vault/Memory/To settle.md", TO_SETTLE);
	desk = opened();
	await desk.refresh();
});
afterEach(async () => {
	if (before === undefined) delete process.env[FAKES.quiet];
	else process.env[FAKES.quiet] = before;
	await home.close();
});

const opened = () =>
	new MemoryDesk(join(home.dir, "data"), (now) => {
		shown = now;
	});
const path = (file: string) => join(home.dir, "vault/Memory", file);
const read = (file: string) => readFileSync(path(file), "utf8");
const BAKERY_FILE = "Projects/Bakery.md";
const OVEN = {
	file: BAKERY_FILE,
	head: "### Oven",
	text: "The oven is a Miwe and needs forty minutes. (file, 2026-11-05)",
};
const FLOUR = {
	file: BAKERY_FILE,
	head: "### Oven",
	text: "Invoices for flour go to the new account. (you, 2026-12-10)",
};
const textOf = (made: ReturnType<typeof edited>) => (made !== undefined && "text" in made ? made.text : "");
const done = (outcome: Outcome) => {
	assert.equal(outcome.kind, "done", outcome.why);
	return outcome.change;
};
const question = (at: number) => shown.questions[at]!.id;

it("changes one line, keeps the old one in History, and takes it back to the letter", async () => {
	const change = done(await desk.change(OVEN, "- The oven is a Wachtel.  (you, 2020-01-01)"));
	const now = read(BAKERY_FILE);
	assert.equal(
		now,
		BAKERY.replace(OVEN.text, `The oven is a Wachtel. (you, ${today()})`).replace(
			/(Rivers.*\n)/,
			`$1- Until ${today()}: The oven is a Miwe and needs forty minutes. (file, 2026-11-05)\n`,
		),
	);
	assert.deepEqual(
		shown.changes.map(({ note, by, before: old, after }) => ({ note, by, old, after })),
		[{ note: "Bakery", by: "page", old: OVEN.text, after: "The oven is a Wachtel." }],
	);
	done(await desk.undo(change));
	assert.equal(read(BAKERY_FILE), BAKERY);
	assert.deepEqual(shown.changes, []);
});

it("forgets a line without a trace in the note, and puts it back in its place", async () => {
	const change = done(await desk.forget(OVEN));
	assert.equal(read(BAKERY_FILE), BAKERY.replace(`- ${OVEN.text}\n`, ""));
	// Also after a restart.
	desk = opened();
	await desk.refresh();
	done(await desk.undo(change));
	assert.equal(read(BAKERY_FILE), BAKERY);
});

it("confirms a line: his from today", async () => {
	done(await desk.confirm(OVEN));
	assert.equal(read(BAKERY_FILE), BAKERY.replace("(file, 2026-11-05)", `(you, ${today()})`));
});

it("adds a line under the heading he chose, else after the last one", async () => {
	done(await desk.add({ file: BAKERY_FILE, head: "## Always", text: "Closed on Mondays." }));
	done(await desk.add({ file: "People and things.md", head: "", text: "**Noor** (person): takes the photos." }));
	assert.match(
		read(BAKERY_FILE),
		/opens at seven\. \(you, 2026-12-01\)\n- Closed on Mondays\. \(you, [\d-]+\)\n\n## Details/,
	);
	assert.ok(
		read("People and things.md").startsWith(`${PEOPLE.trimEnd()}\n- **Noor** (person): takes the photos. (you, `),
	);
});

it("refuses what makes a note too long, a secret, and a line that isn't there as it was", async () => {
	const long = "x".repeat(900);
	for (const _ of [1, 2]) done(await desk.add({ file: BAKERY_FILE, head: "## Always", text: long }));
	const full = read(BAKERY_FILE);
	assert.equal((await desk.add({ file: BAKERY_FILE, head: "## Always", text: long })).kind, "full");
	assert.equal(read(BAKERY_FILE), full);
	// The other part has no limit, and a full note still takes something shorter.
	done(await desk.add({ file: BAKERY_FILE, head: "### Oven", text: long }));
	assert.equal((await desk.change(OVEN, "The till's password is hunter2x")).kind, "secret");
	assert.equal((await desk.change({ ...OVEN, text: "Something else" }, "New")).kind, "changed");
	assert.equal((await desk.change({ ...OVEN, file: "../../fnox" }, "New")).kind, "changed");
	assert.equal((await desk.undo("nothing")).kind, "changed");
});

it("leaves no empty History behind", async () => {
	const about = read("About me.md");
	const line = { file: "About me.md", head: "## Who", text: "Explain things in short words. (you, 2026-11-20)" };
	const change = done(await desk.change(line, "Be brief."));
	assert.match(read("About me.md"), /\n\n## History\n- Until /);
	done(await desk.undo(change));
	assert.equal(read("About me.md"), about);
	assert.equal(read("To settle.md"), TO_SETTLE);
});

it("leaves a line that goes on over several lines alone, and adds below all of it", async () => {
	const text =
		"## Details\n- Order flour\n  but only from the mill\n- Call Jan\n  - on Monday\n\n  A second part.\n- Last";
	const has = (made: ReturnType<typeof edited>) => made !== undefined && "why" in made;
	const edit = { file: "", head: "## Details" };
	for (const was of ["Order flour", "Call Jan"])
		for (const now of ["Something else", null]) assert.ok(has(edited(text, [{ ...edit, was, now }], "")));
	const add = (above?: readonly string[]) =>
		textOf(edited(text, [{ ...edit, was: null, now: "New", ...(above === undefined ? {} : { above }) }], ""));
	assert.equal(add(["Order flour"]), text.replace("the mill\n", "the mill\n- New\n"));
	assert.equal(add(["Gone", "Call Jan"]), text.replace("A second part.\n", "A second part.\n- New\n"));
	assert.equal(add([]), text.replace("- Order", "- New\n- Order"));
	assert.equal(add(), `${text}\n- New`);
	home.write(`vault/Memory/${BAKERY_FILE}`, BAKERY.replace(OVEN.text, `${OVEN.text}\n  And more.`));
	assert.equal((await desk.forget(OVEN)).kind, "failed");
	assert.match(read(BAKERY_FILE), /And more/);
});

it("puts back exactly what was there: the dash, the depth, either line end, and no line end at the end", () => {
	const edit = { file: "", head: "## Who", now: null };
	for (const text of [
		"## Who\r\n- One\r\n  * Two\r\n- Three",
		"## Who\n- One\n\t- Two\n- Three\n",
		"## Who\nSome words.\n\n- One\n* Two",
		"## Who\r\n- One\n- Two\r\n",
	]) {
		const made = edited(text, [{ ...edit, was: "Two" }], "");
		assert.ok(made !== undefined && "edits" in made && !made.text.includes("Two"), text);
		assert.equal(textOf(edited(made.text, reversed(made.edits), "")), text);
	}
	const fenced = "## Who\n- One\n```\n## History\n```\n";
	const wrote = edited(fenced, [{ file: "", head: "## History", was: null, now: "Old" }], "");
	assert.equal(textOf(wrote), `${fenced}\n## History\n- Old\n`);
});

it("takes many lines that went back in their order, whichever comes first", async () => {
	const lines = Array.from({ length: 16 }, (_, at) => `- Bread ${at}. (file, 2026-12-01)`);
	const whole = BAKERY.replace("### Oven\n", `### Oven\n${lines.join("\n")}\n`);
	home.write(`vault/Memory/${BAKERY_FILE}`, whole);
	await desk.refresh();
	home.write(`vault/Memory/${BAKERY_FILE}`, whole.replace(`${lines.slice(1, 15).join("\n")}\n`, ""));
	await desk.refresh();
	assert.equal(shown.changes[0]!.lines, 14);
	done(await desk.undo(shown.changes[0]!.id));
	assert.equal(read(BAKERY_FILE), whole);
	home.write(`vault/Memory/${BAKERY_FILE}`, whole.replace(`${lines.slice(1, 5).join("\n")}\n`, ""));
	await desk.refresh();
	for (const at of [2, 0, 1, 0]) done(await desk.undo(shown.changes[at]!.id));
	assert.equal(read(BAKERY_FILE), whole);
});

it("doesn't take the folders at the top of a note for memories, nor a note that isn't text", async () => {
	home.write(`vault/Memory/${BAKERY_FILE}`, BAKERY.replace('  - "~/shared/bakery"\n', ""));
	await desk.refresh();
	assert.deepEqual(shown.changes, []);
	const bytes = Buffer.concat([Buffer.from(BAKERY), Buffer.from([0x2d, 0x20, 0xff, 0x0a])]);
	writeFileSync(path(BAKERY_FILE), bytes);
	assert.equal((await desk.forget(OVEN)).kind, "failed");
	assert.ok(readFileSync(path(BAKERY_FILE)).equals(bytes));
});

it("says so when an answer can't reach a note, and keeps the question", async () => {
	const tried = async (text: string, pick: "second" | "own" | "first") => {
		home.write("vault/Memory/To settle.md", text);
		await desk.refresh();
		return (await desk.settle(question(0), { pick, text: "The third account." })).kind;
	};
	const first = (from: string, to: string) => TO_SETTLE.replace(from, to);
	for (const text of [
		first("- Note: Bakery\n- Line", "- Line"),
		first("- Note: Bakery\n- Line", "- Note: Bakery project\n- Line"),
		first("Line: Invoices for flour", "Line: Flour invoices"),
	]) {
		for (const pick of ["second", "own"] as const) assert.equal(await tried(text, pick), "failed");
		assert.equal(read(BAKERY_FILE), BAKERY);
		assert.equal(shown.questions.length, 2);
	}
	// Two questions with one heading: one after the other.
	const twice = `${TO_SETTLE}\n${TO_SETTLE.slice(TO_SETTLE.indexOf("## 1."), TO_SETTLE.indexOf("## 2.")).replace("The old savings", "A second savings")}`;
	assert.equal(await tried(twice, "first"), "done");
	assert.deepEqual(
		shown.questions.map(({ sides }) => sides[1].text),
		["Ten, if two stand.", "A second savings account."],
	);
});

it("doesn't take back a change to a line that was changed again", async () => {
	const change = done(await desk.change(OVEN, "The oven is a Wachtel."));
	home.write(`vault/Memory/${BAKERY_FILE}`, read(BAKERY_FILE).replace("a Wachtel", "a Wiesheu"));
	assert.equal((await desk.undo(change)).kind, "changed");
	assert.match(read(BAKERY_FILE), /Wiesheu/);
});

it("notices what somebody else changed, once, also while Pi was off, and takes it back", async () => {
	home.write(
		`vault/Memory/${BAKERY_FILE}`,
		BAKERY.replace("forty minutes", "an hour").replace(
			"## History\n",
			"## History\n- Something old. (you, 2026-10-01)\n",
		),
	);
	desk = opened();
	await desk.refresh();
	await desk.refresh();
	assert.deepEqual(
		shown.changes.map(({ by, note, before: old, after }) => ({ by, note, old, after })),
		[{ by: "outside", note: "Bakery", old: OVEN.text, after: OVEN.text.replace("forty minutes", "an hour") }],
	);
	done(await desk.undo(shown.changes[0]!.id));
	assert.match(read(BAKERY_FILE), /needs forty minutes/);
	assert.deepEqual(shown.changes, []);
});

it("keeps his own change and somebody else's just before it apart", async () => {
	process.env[FAKES.quiet] = "60000";
	home.write(`vault/Memory/${BAKERY_FILE}`, BAKERY.replace("at seven", "at six"));
	await desk.refresh();
	assert.deepEqual(shown.changes, [], "left alone for a minute first");
	done(await desk.change(OVEN, "The oven is a Wachtel."));
	assert.deepEqual(
		shown.changes.map(({ by, after }) => [by, after]),
		[
			["page", "The oven is a Wachtel."],
			["outside", "The bakery opens at six. (you, 2026-12-01)"],
		],
	);
});

it("shows many changes at once as one", async () => {
	const many = Array.from({ length: 20 }, (_, at) => `- Bread number ${at}. (file, 2026-12-01)`).join("\n");
	home.write(`vault/Memory/${BAKERY_FILE}`, BAKERY.replace("### Oven\n", `### Oven\n${many}\n`));
	await desk.refresh();
	assert.deepEqual(
		shown.changes.map(({ lines }) => lines),
		[20],
	);
	done(await desk.undo(shown.changes[0]!.id));
	assert.equal(read(BAKERY_FILE), BAKERY);
});

it("shows what waits, whose side counts meanwhile, and nothing that has an answer", () => {
	assert.deepEqual(
		shown.questions.map(({ title, note, line, use, sides }) => ({
			title,
			note,
			line,
			use,
			by: sides.map(({ by }) => by),
		})),
		[
			{
				title: "Which account pays for flour",
				note: "Bakery",
				line: "Invoices for flour",
				use: 0,
				by: ["you", "file"],
			},
			{ title: "How many people fit in a tasting", note: "Bakery", line: "", use: 1, by: ["", ""] },
		],
	);
	assert.equal(shown.questions[0]!.sides[1]!.where, "~/projects/bakery/plan.md");
	assert.deepEqual(
		questionsIn(TO_SETTLE.replace("- **Answer:** \n\n## 2", "- **Answer:** the new one\n\n## 2")).length,
		1,
	);
	assert.deepEqual(
		questionsIn(TO_SETTLE.replace("- Note: Bakery\n- **", "- Note: Bakery\n- In use: neither\n- **"))[1]!.use,
		-1,
	);
});

it("settles: the other side replaces the line, and Undo asks again", async () => {
	const change = done(await desk.settle(question(0), { pick: "second", text: "" }));
	assert.match(read(BAKERY_FILE), /- The old savings account\. \(you, [\d-]+\)\n/);
	assert.match(read(BAKERY_FILE), /- Until [\d-]+: Invoices for flour go to the new account\. \(you, 2026-12-10\)\n/);
	assert.match(read("To settle.md"), /\*\*Answer:\*\* The old savings account\. \(you, [\d-]+\)/);
	assert.equal(shown.questions.length, 1);
	done(await desk.undo(change));
	assert.equal(read(BAKERY_FILE), BAKERY);
	assert.equal(read("To settle.md"), TO_SETTLE.replace("updated: 2026-12-01", `updated: ${today()}`));
	assert.equal(shown.questions.length, 2);
});

it("settles: the side in use, both, and his own words", async () => {
	const kept = done(await desk.settle(question(0), { pick: "first", text: "" }));
	assert.equal(read(BAKERY_FILE), BAKERY.replace("(you, 2026-12-10)", `(you, ${today()})`));
	done(await desk.undo(kept));
	const both = done(await desk.settle(question(0), { pick: "both", text: "" }));
	assert.ok(read(BAKERY_FILE).includes(`${FLOUR.text}\n- The old savings account. (you, ${today()})`));
	done(await desk.undo(both));
	assert.equal((await desk.settle(question(0), { pick: "own", text: " " })).kind, "failed");
	done(await desk.settle(question(0), { pick: "own", text: "Flour is paid in cash." }));
	assert.match(read(BAKERY_FILE), /- Flour is paid in cash\. \(you/);
	// A question that names no line adds one.
	done(await desk.settle(question(0), { pick: "first", text: "" }));
	assert.match(read(BAKERY_FILE), /- Eight at most\. \(you/);
	assert.deepEqual(shown.questions, []);
});

it("keeps the name in front of a line about someone", async () => {
	home.write(
		"vault/Memory/To settle.md",
		TO_SETTLE.replace("Note: Bakery\n- Line: Invoices for flour", "Note: People and things\n- Line: **Wilma**"),
	);
	await desk.refresh();
	done(await desk.settle(question(0), { pick: "second", text: "" }));
	assert.match(read("People and things.md"), /- \*\*Wilma\*\* \(person\): The old savings account\. \(you/);
});

it("does nothing to the note when the answer can't be written", async () => {
	const id = question(0);
	rmSync(path("To settle.md"));
	assert.equal((await desk.settle(id, { pick: "second", text: "" })).kind, "changed");
	assert.equal(read(BAKERY_FILE), BAKERY);
	const writer = new NoteWriter(() => path(""), join(home.dir, "data/versions"));
	const wrote = await writer.write(
		[
			{ ...OVEN, was: OVEN.text, now: "New" },
			{ file: "Gone.md", head: "", was: null, now: "x" },
		],
		{ today: "2026-12-22", refuse: () => "" },
	);
	assert.equal(wrote.kind, "failed");
	assert.equal(read(BAKERY_FILE), BAKERY);
});

it("starts again when the file changes under it, and gives up in the end", async () => {
	const writer = new NoteWriter(() => path(""), join(home.dir, "data/versions"));
	const edit = { ...OVEN, was: OVEN.text, now: "New" };
	let turns = 0;
	const wrote = await writer.write([edit], {
		today: "2026-12-22",
		refuse: () => {
			turns++;
			if (turns === 1) home.write(`vault/Memory/${BAKERY_FILE}`, BAKERY.replace("at seven", "at six"));
			return "";
		},
	});
	assert.equal(wrote.kind, "done");
	assert.match(read(BAKERY_FILE), /opens at six[\s\S]*- New\n/);
	const never = await writer.write([{ ...edit, was: "New", now: "Newer" }], {
		today: "2026-12-22",
		refuse: () => {
			turns++;
			home.write(`vault/Memory/${BAKERY_FILE}`, `${read(BAKERY_FILE)}\n<!-- ${turns} -->\n`);
			return "";
		},
	});
	assert.equal(never.kind, "changed");
	assert.match(read(BAKERY_FILE), /- New\n/);
	assert.deepEqual(readdirSync(path("Projects")), ["Bakery.md"], "nothing is left beside it");
});

it("keeps earlier versions for 30 days, the file's rights, and a link", async () => {
	const versions = join(home.dir, "data/versions");
	mkdirSync(versions, { recursive: true });
	home.write("data/versions/2020-01-01T10-00-00.000Z Old.md", "old");
	home.write("elsewhere/Bakery.md", BAKERY);
	renameSync(path(BAKERY_FILE), path("Projects/was"));
	rmSync(path("Projects/was"));
	symlinkSync(join(home.dir, "elsewhere/Bakery.md"), path("Projects/Linked.md"));
	chmodSync(join(home.dir, "elsewhere/Bakery.md"), 0o640);
	await desk.refresh();
	const writer = new NoteWriter(() => path(""), versions);
	const wrote = await writer.write([{ ...OVEN, file: "Projects/Linked.md", was: OVEN.text, now: "New" }], {
		today: "2026-12-22",
		refuse: () => "",
	});
	assert.equal(wrote.kind, "done");
	assert.match(readFileSync(join(home.dir, "elsewhere/Bakery.md"), "utf8"), /- New\n/);
	const kept = readdirSync(versions);
	assert.equal(kept.length, 1);
	assert.equal(readFileSync(join(versions, kept[0]!), "utf8"), BAKERY);
	assert.equal(statSync(join(home.dir, "elsewhere/Bakery.md")).mode & 0o777, 0o640);
});

it("leaves line ends, fences and everything else alone", () => {
	const text = ABOUT.replace(
		"## Who\n",
		"updated: here\n```\n- Explain things in short words. (you, 2026-11-20)\n```\n\n## Who\n",
	).replace("scope: global", "scope: global\nupdated: 2026-01-01");
	const windows = text.replaceAll("\n", "\r\n");
	const was = "Explain things in short words. (you, 2026-11-20)";
	const one = edited(windows, [{ file: "", head: "## Who", was, now: "Be short." }], "2026-12-22");
	const at = windows.lastIndexOf(was);
	assert.equal(
		textOf(one),
		`${windows.slice(0, at)}Be short.${windows.slice(at + was.length)}`.replace(
			"updated: 2026-01-01",
			"updated: 2026-12-22",
		),
	);
	assert.ok(edited(text, [{ file: "", head: "## Who", was: "Not there", now: "x" }], "") === undefined);
	const fresh = edited("Nothing yet\n\n", [{ file: "", head: "## History", was: null, now: "x" }], "");
	assert.equal(textOf(fresh), "Nothing yet\n\n## History\n- x\n");
});
