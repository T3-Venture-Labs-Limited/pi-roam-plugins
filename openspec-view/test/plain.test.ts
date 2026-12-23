// What needs no server: the count of tasks and their groups, which copy of a change counts, what the buttons ask for,
// and the address.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { attentionOf, isRequest, requestFor, requestForNew } from "../actions.ts";
import { matches } from "../paths.ts";
import { archivedName, isFor, pickArchived, pickOpen } from "../pick.ts";
import { appRoute, paneRoute, spotRoute } from "../spot.ts";
import { blocksOf, countTasks, groupsOf } from "../tasks.ts";
import { shortPath, titleOf } from "../title.ts";

describe("tasks", () => {
	it("counts as openspec does: any list marker and box, no links", () => {
		const text = "- [x] a\n  - [ ] b\n1. [X] c\n* [~] d\n- [ ]\n- [Some doc](./a.md)\n- [A](https://a.b)\n- plain";
		assert.deepEqual(countTasks(text), { done: 2, total: 5 });
	});

	it("groups by heading, and hides finished tasks with what is under them, not open ones", () => {
		const text =
			"Intro\n\n## 1. One\n- [x] done\n  more of it\n  - [ ] open under it\n- [ ] open\n\n## 2. Two\n- [x] all";
		assert.deepEqual(
			groupsOf(text, false).map(({ title, done, total }) => [title, done, total]),
			[
				["", 0, 0],
				["1. One", 1, 3],
				["2. Two", 1, 1],
			],
		);
		assert.equal(groupsOf(text, true)[1]!.text, "  - [ ] open under it\n- [ ] open".trim());
	});
});

describe("a group's tasks one by one", () => {
	const TEXT = "Read this.\n\n- [x] a\n  under a\n- [ ] b\n  - [ ] b1\n### Part\n- [ ] b\n  ```\n- [ ] code\n  ```\n";

	it("cuts at each outermost task and heading, not inside a task or its code", () => {
		assert.deepEqual(
			blocksOf(TEXT).map(({ text }) => text),
			["Read this.", "- [x] a\n  under a", "- [ ] b\n  - [ ] b1", "### Part", "- [ ] b\n  ```\n- [ ] code\n  ```"],
		);
	});

	it("keeps every other key when one is ticked, added or taken out", () => {
		const keys = (text: string) => blocksOf(text).map(({ key }) => key);
		const before = keys(TEXT);
		assert.equal(new Set(before).size, before.length);
		assert.deepEqual(keys(TEXT.replace("- [x] a", "- [ ] a")), before);
		const added = keys(TEXT.replace("- [x] a", "- [ ] new\n- [x] a"));
		assert.deepEqual(
			added.filter((key) => before.includes(key)),
			before,
		);
		assert.equal(added.length, before.length + 1);
	});

	it("keeps a task's key when a note is added under it, and shows no commented-out task", () => {
		const keys = (text: string) => blocksOf(text).map(({ key }) => key);
		assert.deepEqual(keys(TEXT.replace("  under a", "  under a\n  - a note")), keys(TEXT));
		assert.equal(blocksOf("- [ ] a\n[Owner]: Sam decides this")[0]!.text, "- [ ] a\n[Owner]: Sam decides this");
		assert.deepEqual(
			blocksOf("- [ ] a\n<!-- - [ ] gone\n- [ ] gone too -->\n- [ ] b [link][1]\n\n[1]: https://a.b").map(
				({ text }) => text,
			),
			["- [ ] a", "- [ ] b [link][1]\n\n[1]: https://a.b"],
		);
	});
});

describe("copies", () => {
	const copy = (name: string, worktree: string, done: number, branch = "") => ({
		name,
		root: `/p/${worktree}`,
		worktree,
		branch,
		done,
		total: 50,
	});
	const archived = (id: string, worktree: string) => ({ id, root: `/p/${worktree}`, ...archivedName(id) });

	it("shows the copy with the most ticked tasks, the worktree of its name among equals", () => {
		const picked = pickOpen(
			[copy("dev-1-a", "", 3), copy("dev-1-a", "dev-9-z", 5), copy("dev-1-a", "dev-1-part-2", 5)],
			[],
			undefined,
		);
		assert.deepEqual(
			picked.map((each) => each.worktree),
			["dev-1-part-2"],
		);
	});

	it("shows a worktree its own copy of its own change, and the best copy of every other", () => {
		const copies = [
			copy("dev-1-a", "dev-1-a", 2),
			copy("dev-1-a", "", 4),
			copy("dev-2-b", "dev-1-a", 1),
			copy("dev-2-b", "", 6),
		];
		assert.deepEqual(
			pickOpen(copies, [], "/p/dev-1-a").map((each) => [each.name, each.done]),
			[
				["dev-1-a", 2],
				["dev-2-b", 6],
			],
		);
	});

	it("leaves out a change archived in any checkout, but not a name used again there", () => {
		const copies = [copy("old", "dev-9-z", 9), copy("again", "", 1), copy("again", "dev-9-z", 7)];
		const gone = [archived("2026-12-01-old", ""), archived("2026-11-01-again", "")];
		assert.deepEqual(
			pickOpen(copies, gone, undefined).map((each) => [each.name, each.worktree]),
			[["again", ""]],
		);
	});

	it("lists an archived change once, whatever day each checkout gave it, newest first", () => {
		const rows = pickArchived([
			archived("2026-12-07-a", ""),
			archived("2026-12-03-a", "w"),
			archived("2026-12-09-b", "w"),
			archived("odd", ""),
		]);
		assert.deepEqual(
			rows.map((row) => row.id),
			["2026-12-09-b", "2026-12-07-a", "odd"],
		);
	});

	it("knows a worktree's own change by its folder or its branch", () => {
		assert.ok(isFor("dev-42-part-2", "", "dev-42-filters"));
		assert.ok(isFor("dev-30-paid", "anna/dev-40-go-live", "dev-40-go-live-x"));
		assert.ok(!isFor("dev-4", "", "dev-42-filters"));
		assert.ok(!isFor("", "anna/dev-42", "dev-42-filters"));
	});
});

describe("requests", () => {
	const change = { name: "dev-1-a", root: "/p/w" };

	it("uses the installed commands, naming the folder of a change kept elsewhere", () => {
		assert.equal(
			requestFor("implement", change, { root: "/p/w", store: "", commands: true }),
			"/opsx-apply dev-1-a ",
		);
		const elsewhere = requestFor("archive", change, { root: "/p", store: "", commands: true });
		assert.match(elsewhere, /^\/opsx-archive dev-1-a \(.*\/p\/w: work there\) $/);
		assert.ok(isRequest(elsewhere));
		assert.ok(isRequest(requestForNew(true)));
		assert.ok(!isRequest(`${elsewhere}and hurry`));
	});

	it("asks in words where the commands aren't installed", () => {
		const words = requestFor("implement", change, { root: "/p/w", store: "kb", commands: false });
		assert.match(words, /^Implement the OpenSpec change "dev-1-a" in the OpenSpec store "kb"/);
		assert.ok(!words.startsWith("/"));
	});

	it("says what needs a person", () => {
		const artifacts = (state: "done" | "blocked" | "empty" | "skipped") => [
			{ id: "design", output: "design.md", state },
		];
		assert.deepEqual(attentionOf({ artifacts: artifacts("blocked"), done: 0, total: 0 }), {
			kind: "missing",
			files: ["design"],
		});
		assert.deepEqual(attentionOf({ artifacts: artifacts("empty"), done: 1, total: 2 }), {
			kind: "empty",
			files: ["design"],
		});
		assert.deepEqual(attentionOf({ artifacts: artifacts("skipped"), done: 2, total: 2 }), { kind: "finished" });
		assert.equal(attentionOf({ artifacts: artifacts("done"), done: 1, total: 2 }), undefined);
	});
});

it("reads a change's name as people do", () => {
	assert.deepEqual(titleOf("dev-42-search-filters-api"), { id: "DEV-42", text: "Search filters API" });
	assert.deepEqual(titleOf("faster-search"), { id: "", text: "Faster search" });
	assert.deepEqual(titleOf("dev-7"), { id: "", text: "Dev 7" });
	assert.equal(shortPath("/home/anna/projects/shop"), "~/projects/shop");
	assert.equal(shortPath("/srv/home/anna"), "/srv/home/anna");
});

it("matches a schema's file patterns", () => {
	assert.ok(matches("specs/**/*.md", "specs/a/b/spec.md"));
	assert.ok(matches("specs/**/*.md", "specs/spec.md"));
	assert.ok(!matches("specs/**/*.md", "specs/a/spec.txt"));
	assert.ok(!matches("tasks.md", "old/tasks.md"));
});

it("keeps a place through the address", () => {
	const spot = { list: "specs", item: "identity/user~auth", part: "tasks" } as const;
	assert.deepEqual(spotRoute.parse(spotRoute.format(spot))?.value, spot);
	const app = { folder: "/home/anna/my~work/.kb", spot } as const;
	assert.deepEqual(appRoute.parse(appRoute.format(app))?.value, app);
	const elsewhere = { list: "active", item: "dev-1-a", folder: "/home/anna/kb" } as const;
	assert.deepEqual(paneRoute.parse(paneRoute.format(elsewhere))?.value, elsewhere);
	assert.deepEqual(paneRoute.parse(paneRoute.format(spot))?.value, spot);
	assert.equal(paneRoute.parse(["in"]), undefined);
	assert.deepEqual(appRoute.format(undefined), []);
	assert.equal(appRoute.parse(["relative"]), undefined);
	assert.equal(spotRoute.parse(["nonsense"]), undefined);
});
