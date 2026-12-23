// What the journal reads in a note and changes in it, on made-up notes: nothing he wrote is ever changed or lost.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FAKES } from "../env.ts";
import { changeDay, listDays, readDay } from "../files.ts";
import { listItem, promiseLine, promiseOf, readNote, withEntry, withHabit, withKept } from "../note.ts";
import { HABITS, makeVault, noteOf, TEMPLATE } from "./fakes.ts";

const DAY = "2026-12-22";
const OWN = "- My own line.\n\t- And one below it.\n\nA paragraph with *stars*.";
/** Every line of `before` is in `after`, in the same order. */
function keepsLines(before: string, after: string): void {
	const all = after.split("\n");
	let at = 0;
	for (const line of before.split("\n")) {
		const found = all.indexOf(line, at);
		assert.ok(found >= 0, `lost: ${JSON.stringify(line)}\nin:\n${after}`);
		at = found + 1;
	}
}

describe("reading", () => {
	it("knows the template's own lines from his", () => {
		const empty = readNote(noteOf(DAY), TEMPLATE);
		assert.equal(empty.written, false);
		assert.equal(empty.words, "");
		assert.deepEqual(
			empty.habits,
			HABITS.map((name) => ({ name, done: false })),
		);
		const own = readNote(noteOf(DAY, [1], OWN), TEMPLATE);
		assert.equal(own.words, OWN.replace("\n\n", "\n"));
		assert.equal(own.habits[1]!.done, true);
		assert.equal(own.morning, false);
	});

	it("knows a habit with the day Obsidian's Tasks adds, and keeps that day", () => {
		const text = noteOf(DAY, [1]).replace("- [x] Water the plants", "- [x] Water the plants ✅ 2026-12-22");
		assert.deepEqual(readNote(text, TEMPLATE).habits[1], { name: "Water the plants", done: true });
		assert.ok(withHabit(text, "Water the plants", false).includes("- [ ] Water the plants ✅ 2026-12-22"));
	});

	it("counts a ticked habit alone as a written day", () => {
		assert.equal(readNote(noteOf(DAY, [0]), TEMPLATE).written, true);
	});

	it("takes no heading, tick or promise from a code block or the properties", () => {
		const text = `---\nx: "## Journal"\n---\n\n## Journal\n\n\`\`\`\n### Morning\n- Promise: not one\n\`\`\`\n`;
		const note = readNote(text);
		assert.equal(note.morning, false);
		assert.equal(note.promise, "");
	});

	it("tells an evening from an answer about the promise alone", () => {
		const morning = withEntry(noteOf(DAY), "morning", [promiseLine(promiseOf("", "call"))]);
		const answered = withKept(morning, "partly", "Low energy");
		const note = readNote(answered, TEMPLATE);
		assert.deepEqual(
			[note.promise, note.kept, note.block, note.evening],
			["I will call.", "partly", "Low energy", false],
		);
		assert.equal(readNote(withEntry(answered, "evening", ["- A line."]), TEMPLATE).evening, true);
	});
});

describe("adding", () => {
	it("puts the morning after what he wrote, and the evening after the morning", () => {
		const before = noteOf(DAY, [1], OWN);
		const morning = withEntry(before, "morning", ["- One.", "- Two."]);
		keepsLines(before, morning);
		const both = withEntry(morning, "evening", ["- Three."]);
		keepsLines(morning, both);
		const order = [OWN.split("\n")[0]!, "### Morning", "- Two.", "### Evening", "- Three.", "## Plan"];
		const at = order.map((line) => both.split("\n").indexOf(line));
		assert.deepEqual(
			at,
			at.toSorted((a, b) => a - b),
		);
		assert.ok(!both.includes("\n\n\n"), both);
	});

	it("adds to a morning somebody else wrote, as one list", () => {
		const before = noteOf(DAY, [], "### Morning\n\n- From before.");
		const after = withEntry(before, "morning", ["- New."]);
		assert.ok(after.includes("### Morning\n\n- From before.\n- New.\n"), after);
		keepsLines(before, after);
	});

	it("replaces what it wrote itself, and only while that is unchanged", () => {
		const first = withEntry(noteOf(DAY, [], OWN), "morning", ["- One.", "- Two."]);
		const again = withEntry(first, "morning", ["- Other."], ["- One.\n- Two."]);
		assert.ok(!again.includes("- One."));
		keepsLines(noteOf(DAY, [], OWN), again);
		const touched = first.replace("- One.", "- One, by me.");
		const kept = withEntry(touched, "morning", ["- Other."], ["- One.\n- Two."]);
		assert.ok(kept.includes("- One, by me.\n- Two.\n- Other.\n"), kept);
	});

	it("keeps Windows line ends, and a last line without one", () => {
		const windows = noteOf(DAY, [], OWN).replaceAll("\n", "\r\n");
		const after = withHabit(withEntry(windows, "morning", ["- One."]), HABITS[2], true);
		assert.ok(!/[^\r]\n/.test(after));
		keepsLines(windows.replace(`- [ ] ${HABITS[2]}`, `- [x] ${HABITS[2]}`), after);
		const bare = "## Journal\n- last line";
		assert.equal(withEntry(bare, "evening", ["- One."]), "## Journal\n- last line\n\n### Evening\n\n- One.\n");
	});

	it("gives a note without its headings what it needs, at the end", () => {
		const before = "# Another kind of note\n\nWords.\n";
		const after = withHabit(withEntry(before, "morning", ["- One."]), "Water the plants", true);
		assert.equal(after, `${before}\n## Journal\n\n### Morning\n\n- One.\n\n## Habits\n\n- [x] Water the plants\n`);
		assert.equal(readNote(after).habits[0]!.done, true);
		assert.equal(withEntry("", "morning", ["- One."]), "## Journal\n\n### Morning\n\n- One.\n");
	});

	it("ticks and unticks one habit and touches nothing else", () => {
		const before = noteOf(DAY, [1], OWN);
		const ticked = withHabit(before, HABITS[0], true);
		assert.equal(ticked, before.replace(`- [ ] ${HABITS[0]}`, `- [x] ${HABITS[0]}`));
		assert.equal(withHabit(ticked, HABITS[0], false), before);
		assert.equal(withHabit(before, HABITS[1], true), before);
	});

	it("answers a promise once: another answer takes the place of the first", () => {
		const day = withEntry(noteOf(DAY), "morning", [promiseLine("I will call.")]);
		const no = withKept(day, "no", "The phone");
		assert.ok(no.includes("### Evening\n\n- Promise kept: no. In the way: The phone.\n"), no);
		const yes = withKept(no, "yes", "");
		assert.equal(yes.match(/Promise kept/g)!.length, 1);
		const evening = withEntry(yes, "evening", ["- A line."]);
		assert.ok(evening.includes("- Promise kept: yes.\n- A line.\n"), evening);
		const late = withKept(withEntry(day, "evening", ["- A line."]), "partly", "");
		assert.ok(late.includes("### Evening\n\n- Promise kept: partly.\n- A line.\n"), late);
	});

	it("leaves a line about the promise with words of his own in it", () => {
		const his = "- Promise kept: partly. In the way: Low energy. Neighbours were loud.";
		const day = withEntry(noteOf(DAY), "evening", [his]);
		const after = withKept(day, "no", "The phone");
		assert.ok(after.includes(`- Promise kept: no. In the way: The phone.\n${his}\n`), after);
		assert.deepEqual([readNote(after).kept, readNote(after).block], ["no", "The phone"]);
	});

	it("adds a block once, also when it is asked twice", () => {
		const once = withEntry(noteOf(DAY), "morning", ["- One.", "- Two."]);
		assert.equal(withEntry(once, "morning", ["- One.", "- Two."]), once);
	});

	it("writes under Journal only, whatever else is called Morning", () => {
		const before = noteOf(DAY).replace("## Plan", "## Schedule\n### Morning\n- 09:00 dentist\n\n## Plan");
		assert.equal(readNote(before, TEMPLATE).morning, false);
		const after = withEntry(before, "morning", ["- One."]);
		assert.ok(after.indexOf("- One.") < after.indexOf("## Schedule"), after);
	});

	it("isn't led astray by code marks, open ones and his own", () => {
		const open = noteOf(DAY, [], "```\nnever closed");
		assert.equal(readNote(withEntry(open, "morning", [promiseLine("I will call.")])).promise, "I will call.");
		const typed = withEntry(noteOf(DAY), "morning", [
			...listItem("Run:\n```\nnpm test"),
			promiseLine("I will call."),
		]);
		assert.equal(readNote(withEntry(typed, "evening", ["- ```x```"])).promise, "I will call.");
	});

	it("keeps an answer of several lines inside its item", () => {
		assert.deepEqual(listItem("One\n# Not a heading\n\nThree  "), ["- One", "  # Not a heading", "", "  Three"]);
		const text = withEntry(noteOf(DAY), "morning", [
			...listItem("One\n## Wrap up\nTwo"),
			promiseLine("I will call."),
		]);
		assert.equal(readNote(text, TEMPLATE).promise, "I will call.");
	});

	it("makes a sentence of what he filled in", () => {
		assert.equal(promiseOf(" I finish\nmy tea. ", "write one page."), "When I finish my tea, I will write one page.");
		assert.equal(promiseOf("", "write"), "I will write.");
	});
});

describe("the files", () => {
	let folder: string;
	let journal: string;
	beforeEach(async () => {
		folder = await mkdtemp(join(tmpdir(), "journal-test-"));
		process.env[FAKES.vault] = folder;
		journal = await makeVault(folder);
	});
	afterEach(async () => {
		delete process.env[FAKES.vault];
		await rm(folder, { recursive: true, force: true });
	});

	it("makes a missing note from the template, with its date and without the empty bullet", async () => {
		await changeDay(DAY, (text) => withEntry(text, "morning", ["- One."]));
		const text = (await readDay(DAY))!;
		assert.ok(text.includes("date: 2026-12-22\nday: Tuesday\n") && text.includes("# 2026-12-22\n"), text);
		assert.ok(text.includes("Anything on your mind.\n\n### Morning\n\n- One.\n\n## Plan"), text);
		assert.deepEqual(await listDays(), [DAY]);
	});

	it("keeps what is written into the note at the same moment", async () => {
		const path = join(journal, `${DAY}.md`);
		await writeFile(path, noteOf(DAY));
		let calls = 0;
		await changeDay(DAY, (text) => {
			// Obsidian saves between our reading and our writing, twice.
			if (calls++ < 2) writeFileSync(path, `${text}\nFrom Obsidian ${calls}.\n`);
			return withEntry(text, "morning", ["- One."]);
		});
		const text = await readFile(path, "utf8");
		for (const words of ["From Obsidian 1.", "From Obsidian 2.", "- One."]) assert.ok(text.includes(words), text);
		assert.equal(calls, 3);
	});

	it("waits for a save that has emptied the note, and takes up one that comes late", { timeout: 60_000 }, async () => {
		const his = Array.from({ length: 40 }, (_, at) => `- His line ${at}.`).join("\n");
		for (const gap of [0, 1, 2, 5, 20, 80])
			for (let run = 0; run < 5; run++) {
				const path = join(journal, `${DAY}.md`);
				await writeFile(path, noteOf(DAY, [], his));
				const saving = (async () => {
					const file = await open(path, "w");
					await new Promise((resolve) => setTimeout(resolve, gap));
					await file.writeFile(noteOf(DAY, [], `${his}\n- Just now.`));
					await file.close();
				})();
				await new Promise((resolve) => setTimeout(resolve, run));
				await Promise.all([saving, changeDay(DAY, (text) => withEntry(text, "morning", ["- One."]))]);
				const text = await readFile(path, "utf8");
				for (const words of ["- His line 0.", "- His line 39.", "- Just now."])
					assert.ok(text.includes(words), `${gap} ms: ${words}`);
			}
	});

	it("doesn't touch a note that isn't UTF-8", async () => {
		const path = join(journal, `${DAY}.md`);
		const bytes = Buffer.from([0x23, 0x20, 0x63, 0x61, 0x66, 0xe9, 0x0a]);
		await writeFile(path, bytes);
		await assert.rejects(
			changeDay(DAY, (text) => `${text}x`),
			/UTF-8/,
		);
		assert.deepEqual(await readFile(path), bytes);
	});

	it("makes twenty changes at once without losing one, and leaves nothing beside the note", async () => {
		await Promise.all(
			Array.from({ length: 20 }, (_, at) => changeDay(DAY, (text) => withEntry(text, "evening", [`- Line ${at}.`]))),
		);
		const text = (await readDay(DAY))!;
		for (let at = 0; at < 20; at++) assert.ok(text.includes(`- Line ${at}.\n`));
		assert.deepEqual(
			(await readdir(journal)).filter((name) => name.includes(DAY)),
			[`${DAY}.md`],
		);
	});

	it("never falls back on his vault under a test, also for a write that comes late", async () => {
		delete process.env[FAKES.vault];
		await assert.rejects(
			changeDay(DAY, (text) => `${text}x`),
			/names no vault/,
		);
	});

	it("leaves the note whole and tells when it can't be written", async () => {
		await rm(folder, { recursive: true, force: true });
		await assert.rejects(changeDay(DAY, (text) => `${text}x`));
		await assert.rejects(
			changeDay("../../etc/passwd", (text) => text),
			/no day/,
		);
	});
});
