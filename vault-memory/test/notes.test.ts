// The notes as they are read, which one belongs to a folder, and what is taken out before a text leaves the laptop.
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { noteFor } from "../folders.ts";
import { masked, worthLooking } from "../masking.ts";
import { ABOUT_MAX, NotesReader, parseNote } from "../notes.ts";
import { candidates, KEPT_MAX, kept } from "../picking.ts";
import { ABOUT, BAKERY, type Home, madeUpHome } from "./fakes.ts";

let home: Home;
beforeEach(async () => {
	home = await madeUpHome();
});
afterEach(() => home.close());

const memory = () => join(home.dir, "vault", "Memory");

it("reads lines with their origin and date, and leaves the history out", () => {
	const note = parseNote("Projects/Bakery.md", BAKERY)!;
	assert.deepEqual([note.kind, note.title, note.problem, note.over], ["project", "Bakery", "", 0]);
	assert.deepEqual(note.folders, ["~/projects/bakery", "~/shared/bakery"]);
	assert.deepEqual(note.retired, ["~/projects/old-bakery"]);
	assert.equal(note.told, "- The bakery opens at seven. (you, 2026-12-01)");
	assert.deepEqual(
		note.lines.map(({ by, date, always }) => [by, date, always]),
		[
			["you", "2026-12-01", true],
			["file", "2026-11-05", false],
			["you", "2026-12-10", false],
		],
	);
	assert.ok(!note.lines.some(({ text }) => text.includes("Rivers")));
});

it("takes a line without a date, says how much too long a note is, and gives it whole", () => {
	const note = parseNote("About me.md", `${ABOUT}- Likes rye.\n- ${"x".repeat(ABOUT_MAX)}\n`)!;
	assert.deepEqual([note.lines.at(-2)!.by, note.lines.at(-2)!.date], ["", ""]);
	assert.ok(note.over > 0);
	assert.ok(note.told.endsWith("x".repeat(100)));
});

it("goes on with broken frontmatter and says what is wrong", () => {
	const open = parseNote("Projects/A.md", "---\nfolders: [~/a]\n## Always\n- One. (you, 2026-01-01)\n")!;
	assert.match(open.problem, /has no end/);
	assert.equal(open.lines.length, 1);
	const odd = parseNote("Projects/B.md", '---\n{{\nfolders: ["~/a", ~/b]\n---\n## Always\n- One.\n')!;
	assert.match(odd.problem, /can't be read: \{\{/);
	assert.deepEqual(odd.folders, ["~/a", "~/b"]);
	assert.equal(parseNote("To settle.md", "---\ntype: memory-questions\n---\n- Which?\n"), undefined);
});

it("reads a note again once it changed, and says when the folder is missing", async () => {
	const reader = new NotesReader();
	assert.deepEqual(
		(await reader.read(memory())).notes.map(({ file }) => file),
		["About me.md", "People and things.md", "Projects/Bakery.md"],
	);
	home.write("vault/Memory/About me.md", ABOUT.replace("short words", "pictures"));
	assert.match((await reader.read(memory())).notes[0]!.told, /Explain things in pictures/);
	rmSync(join(memory(), "People and things.md"));
	assert.equal((await reader.read(memory())).notes.length, 2);
	rmSync(memory(), { recursive: true });
	assert.match((await reader.read(memory())).problem, /There is no folder/);
});

it("finds the note for a folder: inside it, by a link, the closest, a project's own folder, or none", async () => {
	home.write(
		"vault/Memory/Projects/Oven.md",
		'---\nfolders:\n  - "~/projects/bakery/oven"\n---\n## Always\n- Hot. (you, 2026-12-02)\n',
	);
	mkdirSync(join(home.dir, "projects/bakery/.worktrees/new"), { recursive: true });
	mkdirSync(join(home.dir, "projects/bakery/oven/doors"), { recursive: true });
	mkdirSync(join(home.dir, "projects/bakery-website"), { recursive: true });
	symlinkSync(join(home.dir, "projects/bakery"), join(home.dir, "bakery"));
	const { notes } = await new NotesReader().read(memory());
	const lead = async (paths: readonly string[]) => paths.map((path) => realpathSync(path, { encoding: "utf8" }));
	mkdirSync(join(home.dir, "shared/bakery"), { recursive: true });
	mkdirSync(join(home.dir, "elsewhere"));
	const title = async (...folders: string[]) =>
		(
			await noteFor(
				folders.map((folder) => join(home.dir, folder)),
				notes,
				home.dir,
				lead,
			)
		)?.title;
	assert.equal(await title("projects/bakery/.worktrees/new"), "Bakery");
	assert.equal(await title("bakery"), "Bakery");
	assert.equal(await title("projects/bakery/oven/doors"), "Oven");
	assert.equal(await title("projects/bakery-website"), undefined);
	assert.equal(await title("elsewhere", "projects/bakery"), "Bakery");
	assert.equal(await title(), undefined);
});

it("leaves the history of About me out of what chats are told", () => {
	const note = parseNote(
		"About me.md",
		`${ABOUT}\n## History\n- Tea: Lipton, now loose. (you, 2026-11-01)\n\n## Likes\n- Rye. (you, 2026-12-01)\n`,
	)!;
	assert.doesNotMatch(note.told, /Lipton|History/);
	assert.match(note.told, /short words[\s\S]*## Likes\n- Rye/);
	assert.ok(!note.lines.some(({ text }) => text.includes("Lipton")));
});

it("cuts a very long line for the chats", async () => {
	home.write("vault/Memory/People and things.md", `- **Long** (person): ${"word ".repeat(2_000)} (you, 2026-12-01)\n`);
	const { notes } = await new NotesReader().read(memory());
	const line = candidates(notes, undefined).find((each) => each.includes("**Long**"))!;
	assert.ok(line.length < 1_100 && line.endsWith("… [People and things]"));
});

it("offers the lines a chat doesn't have, its own project's first, and keeps 30", async () => {
	const { notes } = await new NotesReader().read(memory());
	const bakery = notes.find(({ title }) => title === "Bakery");
	const inside = candidates(notes, bakery);
	assert.ok(!inside.some((line) => line.includes("opens at seven") || line.includes("short words")));
	assert.ok(
		inside.some(
			(line) =>
				line === "**Wilma** (person): bakes the sourdough at the bakery. (you, 2026-11-11) [People and things]",
		),
	);
	assert.match(candidates(notes, undefined).at(-1)!, /\[Bakery\]$/);
	const many = Array.from({ length: 40 }, (_each, index) => `line ${index}`);
	assert.equal(kept(many.slice(0, 28), many, many.slice(28, 34)).length, KEPT_MAX);
	assert.deepEqual(kept(["line 0", "gone", "line 1"], many, ["line 1", "line 2"]), ["line 0", "line 1", "line 2"]);
	assert.equal(kept(many.slice(0, 28), many, many.slice(28, 34))[0], "line 4");
});

it("takes out secrets, also those without a known form, and leaves ordinary text", () => {
	// Made up, in the three forms the study's masking missed, and a few others.
	for (const [text, secret] of [
		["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", "aB3dE5fG7hJ9"],
		["here is the api token 1b2c3d4e-1111-2222-3333-444455556666", "1b2c3d4e"],
		["username is sam_1 and password is teapot", "teapot"],
		["the password: hunter22 works", "hunter22"],
		["passcode = Summer2026!", "Summer2026"],
		["PIN is 4821 for the phone", "4821"],
		['{"password": "hunter22"}', "hunter22"],
		['"client_secret": "Zq8wLm2x9Ra"', "Zq8wLm2x9Ra"],
		["ADMIN_TOKEN: sup3rs3cret", "sup3rs3cret"],
		["SMTP_PASS=s3cretpw", "s3cretpw"],
		["the password for the admin panel is Summer2026!", "Summer2026"],
		["the password of the router is Summer2026!", "Summer2026"],
		["my password is now hunter22", "hunter22"],
		["postgres://admin:S3cretPw9@db:5432/app", "S3cretPw9"],
		["passwords: hunter22", "hunter22"],
		["use sk-or-v1-abcdef0123456789abcdef", "abcdef0123"],
		["key 9fA3kQ7zLm2Xw8RtYb4N please", "9fA3kQ7zLm2X"],
		["write to jane@example.com or +1 202 555 0143", "jane@example"],
	] as const)
		assert.ok(!masked(text).includes(secret), `${text} -> ${masked(text)}`);
	for (const text of [
		"Change the password screen so that the key moments stand out",
		"open ~/projects/bakery/openspec/changes/2026-12-22-new-oven/design.md",
		"/home/sam/Documents/vault/Projects/v2/plan.md and iPhone15ProMaxSimulator",
		"The key is that we ship, and the token is worth more than the secret is old",
		"The password is not needed here, the password field is empty and tests pass",
		"DEV-40: the PIN screen comes in version 2026.12.22, see D-7",
		"the token launch is in February and secret sauce stays secret",
	])
		assert.equal(masked(text), text);
});

it("looks nothing up for a go-ahead or a bare secret", () => {
	for (const text of [
		"yes, continue",
		"ok go ahead and do it please",
		"1",
		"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",
		"Alright, that looks great, continue",
	])
		assert.equal(worthLooking(text), false, text);
	assert.equal(worthLooking("Send the invoice for the flour"), true);
});
