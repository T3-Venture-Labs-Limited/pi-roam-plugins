// The index of documents in its own process, and what a lookup makes of it.
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Found, lookUp, newestFirst, wordsOf } from "../documents.ts";
import { Indexer } from "../indexer.ts";
import { Jev } from "../jev.ts";
import { Links } from "../links.ts";
import { git, type Home, madeUpHome } from "./fakes.ts";

let home: Home;
let indexer: Indexer;
beforeEach(async () => {
	home = await madeUpHome();
	indexer = new Indexer(
		fileURLToPath(new URL("../indexer/main.mjs", import.meta.url)),
		join(home.dir, "documents.db"),
	);
});
afterEach(async () => {
	indexer.close();
	await home.close();
});

const at = (path: string) => join(home.dir, path);
const never = new AbortController().signal;
const found = async (question: string, ...within: string[]) =>
	(await indexer.search(wordsOf(question), within.map(at), 24, 5_000)).map(({ path }) =>
		path.slice(home.dir.length + 1),
	);

it("reads the vault and named folders, and never the places left out", async () => {
	const text = "# Sourdough\n\nThe sourdough starter is fed every morning with rye.\n";
	for (const path of [
		"vault/Recipes/Sourdough.md",
		"vault/Journal/2026-12-01.md",
		"vault/human/Journal/old.md",
		"vault/Inbox/letters.md",
		"vault/archive/Sourdough 2024.md",
		"vault/Memory/Projects/Notes.md",
		"projects/bakery/docs/sourdough.md",
		"projects/bakery/node_modules/x/README.md",
		"projects/bakery/.worktrees/a/docs/sourdough.md",
		"projects/bakery/openspec/changes/archive/2025/design.md",
		"projects/bakery/data.csv",
		"projects/bakery/.env",
		"projects/old-bakery/plan.md",
		"projects/bakery/old/retired.md",
		"projects/tea/sourdough.md",
	])
		home.write(path, text);
	home.write("projects/bakery/docs/before.md", `---\nstatus: superseded\n---\n${text}`);
	home.write("projects/bakery/docs/older.md", `# Plan\n\nSuperseded on 2 November. ${text}`);
	symlinkSync(at("projects/bakery/docs"), at("vault/bakery docs"));
	indexer.read(
		[at("vault"), at("projects/bakery"), at("projects/tea"), at("projects/old-bakery")],
		[at("projects/old-bakery"), at("projects/bakery/old")],
	);
	const { documents } = await indexer.round(20_000);
	assert.deepEqual((await found("sourdough starter", "vault", "projects/bakery")).sort(), [
		"projects/bakery/docs/sourdough.md",
		"vault/Recipes/Sourdough.md",
	]);
	assert.deepEqual(await found("sourdough starter", "projects/tea"), ["projects/tea/sourdough.md"]);
	// Those that say they are superseded are known, so they aren't read each time, but never found.
	assert.equal(documents, 5);
	assert.deepEqual(await found("sourdough", "projects/old-bakery"), []);
});

it("follows changes: a new text, a file gone, a folder no note names any more", async () => {
	home.write("projects/bakery/a.md", "# A\n\nThe mixer has a loud engine and a steel bowl.\n");
	home.write("projects/tea/b.md", "# B\n\nThe kettle whistles when the water is hot enough.\n");
	indexer.read([at("projects/bakery"), at("projects/tea")], []);
	await indexer.round(20_000);
	assert.deepEqual(await found("kettle whistles", "projects/tea"), ["projects/tea/b.md"]);
	home.write("projects/bakery/a.md", "# A\n\nThe mixer was replaced by a quiet Italian one.\n");
	indexer.read([at("projects/bakery")], []);
	await indexer.round(20_000);
	assert.deepEqual(await found("steel engine", "projects/bakery"), []);
	assert.deepEqual(await found("quiet Italian", "projects/bakery"), ["projects/bakery/a.md"]);
	assert.deepEqual(await found("kettle whistles", "projects/tea"), []);
});

it("dates a passage by its lines, not by its file", async () => {
	const repository = at("projects/bakery");
	home.write(
		"projects/bakery/AGENTS.md",
		"# Rules\n\n## Prices\nA loaf costs 4 euros in the shop these days.\n\n## Hours\nWe open at seven in the morning, also in winter.\n",
	);
	git(repository, "2026-11-18T10:00:00Z", "init", "-q");
	git(repository, "2026-11-18T10:00:00Z", "add", ".");
	git(repository, "2026-11-18T10:00:00Z", "commit", "-qm", "one");
	home.write(
		"projects/bakery/AGENTS.md",
		"# Rules\n\n## Prices\nA loaf costs 4 euros in the shop these days.\n\n## Hours\nWe open at eight in the morning, also in winter.\n",
	);
	git(repository, "2026-12-22T10:00:00Z", "commit", "-qam", "two");
	home.write(
		"vault/Prices.md",
		"---\nupdated: 2026-11-23\n---\n# Prices\n\nA loaf costs 5 euros in the shop from now on.\n",
	);
	const plain = home.write("vault/Notes/plain.md", "# Plain\n\nA loaf is a loaf, whatever the shop says about it.\n");
	utimesSync(plain, new Date("2026-10-05T12:00:00Z"), new Date("2026-10-05T12:00:00Z"));
	home.write("vault/Notes/said.md", "# Said\n\n- A loaf keeps two days in a paper bag. (you, 2026-12-03)\n");
	indexer.read([at("vault"), repository], []);
	await indexer.round(20_000);
	const passages = await indexer.search(wordsOf("loaf"), [at("vault"), repository], 24, 5_000);
	const dates = await indexer.dates(passages, wordsOf("loaf"), 10_000);
	const by = Object.fromEntries(
		passages.map(({ path, head }, index) => [`${path.split("/").at(-1)} ${head.split(" ").at(-1)}`, dates[index]]),
	);
	assert.deepEqual(by["AGENTS.md Prices"], { date: "2026-11-18", known: "git" });
	assert.deepEqual(by["Prices.md Prices"], { date: "2026-11-23", known: "document" });
	assert.deepEqual(by["plain.md Plain"], { date: "2026-10-05", known: "file" });
	assert.deepEqual(by["said.md Said"], { date: "2026-12-03", known: "text" });
	// The file saved last holds the older price: the other one comes first.
	const looked = await lookUp(indexer, new Jev(), "what a loaf costs in euros", [at("vault"), repository], never);
	assert.deepEqual(
		looked.map(({ body, older }) => [/costs (\d)/.exec(body)?.[1], older]),
		[
			["5", false],
			["4", true],
		],
	);
});

it("dates a passage by the line that holds what was asked for", async () => {
	const repository = at("projects/bakery");
	home.write(
		"projects/bakery/AGENTS.md",
		"# Rules\n\n- The recipes are kept in the blue binder.\n- We open at seven.\n",
	);
	git(repository, "2026-11-18T10:00:00Z", "init", "-q");
	git(repository, "2026-11-18T10:00:00Z", "add", ".");
	git(repository, "2026-11-18T10:00:00Z", "commit", "-qm", "one");
	home.write(
		"projects/bakery/AGENTS.md",
		"# Rules\n\n- The recipes are kept in the blue binder.\n- We open at eight.\n",
	);
	git(repository, "2026-12-22T10:00:00Z", "commit", "-qam", "two");
	indexer.read([repository], []);
	await indexer.round(20_000);
	for (const [question, date] of [
		["Where are the recipes kept, which binder?", "2026-11-18"],
		["When do we open?", "2026-12-22"],
	] as const) {
		const passages = await indexer.search(wordsOf(question), [repository], 24, 5_000);
		assert.deepEqual(await indexer.dates(passages, wordsOf(question), 10_000), [{ date, known: "git" }]);
	}
});

it("takes a line changed since the last commit for the newest", async () => {
	const repository = at("projects/bakery");
	home.write("projects/bakery/prices.md", "# Prices\n\nA loaf costs 4 euros in the shop these days.\n");
	git(repository, "2026-01-10T10:00:00Z", "init", "-q");
	git(repository, "2026-01-10T10:00:00Z", "add", ".");
	git(repository, "2026-01-10T10:00:00Z", "commit", "-qm", "one");
	home.write("projects/bakery/prices.md", "# Prices\n\nA loaf costs 6 euros in the shop these days.\n");
	home.write(
		"vault/Prices.md",
		"---\nupdated: 2025-11-23\n---\n# Prices\n\nA loaf costs 5 euros in the shop from now on.\n",
	);
	indexer.read([at("vault"), repository], []);
	await indexer.round(20_000);
	const passages = await indexer.search(wordsOf("loaf"), [repository], 24, 5_000);
	const [date] = await indexer.dates(passages, wordsOf("loaf"), 10_000);
	assert.equal(date!.known, "git");
	assert.ok(date!.date > "2026-01-10", date!.date);
	const looked = await lookUp(indexer, new Jev(), "what a loaf costs in euros", [at("vault"), repository], never);
	assert.deepEqual(
		looked.map(({ body, older }) => [/costs (\d)/.exec(body)?.[1], older]),
		[
			["6", false],
			["5", true],
		],
	);
});

it("finds a document that only speaks of something superseded", async () => {
	home.write("vault/Prices.md", "# Prices\n\nThe old price list is superseded. A loaf costs six euros.\n");
	home.write("vault/Old prices.md", "# Prices\n\n> **Superseded 2 November 2026.** A loaf costs three euros.\n");
	home.write("vault/Older prices.md", "# Prices\n\nThis page is now superseded. A loaf costs two euros.\n");
	indexer.read([at("vault")], []);
	await indexer.round(20_000);
	assert.deepEqual(await found("loaf costs euros", "vault"), ["vault/Prices.md"]);
});

it("goes on when folders come, go, or stand in one another", async () => {
	home.write("p/a/sub/one.md", "# One\n\nThe first page is about marmalade and butter.\n");
	home.write("p/a/two.md", "# Two\n\nThe second page is about marmalade and cheese.\n");
	const three = "# Three\n\nThe third page is about marmalade and nothing else.\n";
	indexer.read([at("p/a/sub"), at("p/later")], []);
	await indexer.round(20_000);
	assert.deepEqual(await found("marmalade", "p"), ["p/a/sub/one.md"]);
	indexer.read([at("p/a/sub"), at("p/a"), at("p/later")], []);
	home.write("p/later/three.md", three);
	const { trouble } = await indexer.round(20_000);
	assert.equal(trouble, "");
	assert.deepEqual((await found("marmalade", "p")).sort(), ["p/a/sub/one.md", "p/a/two.md", "p/later/three.md"]);
	indexer.read([at("p/a/sub")], []);
	await indexer.round(20_000);
	assert.deepEqual(await found("marmalade", "p"), ["p/a/sub/one.md"]);
});

it("doesn't wait for a folder that hangs, and asks for it once", async () => {
	const asked: string[] = [];
	const links = new Links(([path]) => {
		asked.push(path!);
		return path === "/slow" ? new Promise(() => {}) : Promise.resolve([`${path}/real`]);
	});
	const start = Date.now();
	assert.deepEqual(await links.of(["/slow", "/quick"]), ["/slow", "/quick/real"]);
	assert.ok(Date.now() - start < 1_500);
	const again = Date.now();
	assert.deepEqual(await links.of(["/slow", "/quick"]), ["/slow", "/quick/real"]);
	assert.ok(Date.now() - again < 100);
	assert.deepEqual(asked, ["/slow", "/quick"]);
});

it("answers nothing when nothing fits well", async () => {
	home.write("vault/Tea.md", "# Tea\n\nThe kettle is on the stove in the kitchen.\n");
	indexer.read([at("vault")], []);
	await indexer.round(20_000);
	assert.deepEqual(
		await lookUp(indexer, new Jev(), "kettle repairs in Springfield by whom", [at("vault")], never),
		[],
	);
	assert.deepEqual(await lookUp(indexer, new Jev(), "the of and", [at("vault")], never), []);
});

it("marks only what a newer passage contradicts", () => {
	const passage = (date: string): Found => ({
		path: date,
		first: 1,
		last: 2,
		head: "",
		body: "",
		dated: "",
		date: date.replace("~", ""),
		known: date.startsWith("~") ? "file" : "git",
		older: false,
	});
	const order = (pairs: string[], ...dates: string[]) =>
		newestFirst(dates.map(passage), new Set(pairs)).map(({ date, older }) => `${date}${older ? " older" : ""}`);
	assert.deepEqual(order([], "2026-01-01", "2026-02-01"), ["2026-01-01", "2026-02-01"]);
	assert.deepEqual(order(["0-1"], "2026-01-01", "2026-02-01"), ["2026-02-01", "2026-01-01 older"]);
	assert.deepEqual(order(["0-1", "0-2"], "2026-01-01", "", "2026-01-01"), ["2026-01-01", "", "2026-01-01"]);
	assert.deepEqual(order(["0-1", "1-2"], "2026-03-01", "2026-02-01", "2026-04-01"), [
		"2026-03-01",
		"2026-04-01",
		"2026-02-01 older",
	]);
	// "~": known from the file's time alone, which only says that the text isn't newer than that.
	assert.deepEqual(order(["0-1"], "2026-01-01", "~2026-02-01"), ["2026-01-01", "2026-02-01"]);
	assert.deepEqual(order(["0-1"], "~2026-01-01", "2026-02-01"), ["2026-02-01", "2026-01-01 older"]);
});

it("comes back after its process was killed", { timeout: 30_000 }, async () => {
	home.write("vault/Tea.md", "# Tea\n\nThe kettle is on the stove in the kitchen.\n");
	indexer.read([at("vault")], []);
	await indexer.round(20_000);
	mkdirSync(at("empty"));
	process.kill(indexer.pid!, "SIGKILL");
	for (;;) {
		try {
			assert.deepEqual(await found("kettle stove", "vault"), ["vault/Tea.md"]);
			break;
		} catch (error) {
			if (error instanceof assert.AssertionError) throw error;
			await new Promise((done) => setTimeout(done, 100));
		}
	}
});
