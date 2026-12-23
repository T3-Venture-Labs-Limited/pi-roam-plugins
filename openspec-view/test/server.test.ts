// The plugin on a real server, over a repository made here with a worktree, read with the real `openspec` and `git`:
// what is shown and from which checkout, that it follows the files, who may read what, and that nothing is written.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project as CodingProject } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { AllProjects, Pins, Planning, type Project, type ProjectRead } from "../contract.ts";
import { followProject } from "../follow-project.ts";
import { nothingKnown, readProject } from "../reader.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let owner: PagePerson;
let base: string;
let repo: string;
let worktree: string;
let pi: WorkspaceId;
let home: WorkspaceId;
/** A session of the project, working in its folder. */
let session: WorkspaceId;
let machine: MachineId;

const run = (cwd: string, command: string, ...args: string[]) =>
	execFileSync(command, args, { cwd, stdio: "pipe", env: { ...process.env, OPENSPEC_TELEMETRY: "0" } });

async function put(root: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [name, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, name)), { recursive: true });
		await writeFile(join(root, name), text);
	}
}

before(async () => {
	// Not below a home folder: `openspec` looks for a root in every folder above.
	base = await realpath(await mkdtemp("/tmp/openspec-test-"));
	repo = join(base, "shop");
	worktree = join(repo, ".worktrees/dev-2-pay");
	const spec =
		"## ADDED Requirements\n\n### Requirement: Pay\nIt SHALL take a payment.\n\n#### Scenario: Paid\n- **WHEN** paid\n- **THEN** done\n";
	await put(repo, {
		"openspec/config.yaml": "schema: spec-driven\n",
		"openspec/specs/cart/spec.md": "# cart\n",
		"openspec/changes/dev-1-login/.openspec.yaml": "schema: spec-driven\n",
		"openspec/changes/dev-1-login/proposal.md": "",
		"openspec/changes/dev-2-pay/.openspec.yaml": "schema: spec-driven\n",
		"openspec/changes/dev-2-pay/proposal.md": "# Pay\n",
		"openspec/changes/dev-2-pay/design.md": "# Design\n",
		"openspec/changes/dev-2-pay/specs/pay/spec.md": spec,
		"openspec/changes/dev-2-pay/tasks.md": "## 1. All\n- [ ] a\n- [ ] b\n",
		"openspec/changes/dev-2-pay/notes/review.txt": "fine\n",
		"openspec/changes/dev-3-gone/proposal.md": "# Gone\n",
		".gitignore": ".worktrees/\n",
		"secret.txt": "not OpenSpec's\n",
	});
	run(repo, "git", "init", "-q", "-b", "main");
	run(repo, "git", "add", "-A");
	run(repo, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start");
	run(repo, "git", "worktree", "add", "-q", worktree, "-b", "anna/dev-2-pay");
	await put(worktree, {
		"openspec/changes/dev-2-pay/tasks.md": "## 1. All\n- [x] a\n- [ ] b\n",
		"openspec/changes/archive/2026-12-01-dev-3-gone/tasks.md": "- [x] a\n- [ ] b\n",
	});
	await rm(join(worktree, "openspec/changes/dev-3-gone"), { recursive: true });
	await mkdir(join(base, "empty"));

	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
		const device = await until(thing, (id) => id !== "", within("this device", ctx));
		machine = idOf(ThisDevice, { thing: ids.thing(device), kind: ThisDevice.name })!;
		const input = { folder: ids.folder(repo) };
		home = (await makeWorkspace(things, CodingProject, { workspace: pi, name: "Shop", input, by }, ctx)).workspace;
		const made = { workspace: home, name: "Work", input: { model: null }, by };
		session = (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace;
	}, context);
});

after(async () => {
	await t?.close(context);
	await rm(base, { recursive: true, force: true });
});

async function as<T>(who: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

const planning = (ctx: Ctx<PiRoamPrincipal>, folder: string, workspace = home) =>
	ctx.get(Planning, { workspace, machine, folder });

const ready = (read: ProjectRead): read is Project => read.kind === "ready";

it("shows each change once, from the checkout that is furthest, with what is written", async () => {
	await as(owner, async (ctx) => {
		const read = (await until((await planning(ctx, repo)).read, ready, within("the project", ctx))) as Project;
		assert.equal(read.name, "shop");
		assert.equal(read.worktrees, 2);
		assert.equal(read.commands, false);
		const rows = read.changes.map(({ name, worktree, done, total }) => [name, worktree, done, total]);
		assert.deepEqual(rows.sort(), [
			["dev-1-login", "", 0, 0],
			["dev-2-pay", "dev-2-pay", 1, 2],
		]);
		const states = (name: string) =>
			read.changes.find((change) => change.name === name)!.artifacts.map(({ id, state }) => `${id}:${state}`);
		assert.deepEqual(states("dev-2-pay"), ["proposal:done", "specs:done", "design:done", "tasks:done"]);
		assert.deepEqual(states("dev-1-login"), ["proposal:empty", "specs:ready", "design:ready", "tasks:blocked"]);
		assert.deepEqual(
			read.archived.map(({ name, date, done, total }) => [name, date, done, total]),
			[["dev-3-gone", "2026-12-01", 1, 2]],
		);
		assert.deepEqual(
			read.specs.map(({ name }) => name),
			["cart"],
		);
	});
});

it("follows the files: a ticked task shows by itself, within 5 seconds", async () => {
	await as(owner, async (ctx) => {
		const ref = await planning(ctx, worktree);
		const done = (read: ProjectRead) => (ready(read) ? read.changes.find(({ own }) => own)?.done : undefined);
		await until(ref.read, (read) => done(read) === 1, within("the first read", ctx));
		const start = performance.now();
		await put(worktree, { "openspec/changes/dev-2-pay/tasks.md": "## 1. All\n- [x] a\n- [x] b\n" });
		await until(ref.read, (read) => done(read) === 2, within("the ticked task", ctx));
		const took = performance.now() - start;
		assert.ok(took < 5_000, `took ${took} ms`);
		await put(worktree, { "openspec/changes/dev-2-pay/tasks.md": "## 1. All\n- [x] a\n- [ ] b\n" });
		await until(ref.read, (read) => done(read) === 1, within("the task open again", ctx));
	});
});

it("lists and reads a change's files, checks it, and writes nothing", async () => {
	const before = await everything(repo);
	await as(owner, async (ctx) => {
		const ref = await planning(ctx, repo);
		const path = `${worktree}/openspec/changes/dev-2-pay`;
		const files = await ref.files({ path }, ctx);
		assert.deepEqual([...files].sort(), [
			"design.md",
			"notes/review.txt",
			"proposal.md",
			"specs/pay/spec.md",
			"tasks.md",
		]);
		assert.deepEqual(await ref.text({ path: `${path}/proposal.md` }, ctx), { kind: "text", text: "# Pay\n" });
		assert.equal((await ref.check({ path }, ctx)).valid, true);
		const bad = await ref.check({ path: `${repo}/openspec/changes/dev-1-login` }, ctx);
		assert.equal(bad.valid, false);
		assert.ok(bad.issues.length > 0);
		await ref.refresh(ctx);
	});
	assert.deepEqual(await everything(repo), before);
});

it("reads nothing outside an openspec folder, also through a way back out", async () => {
	await as(owner, async (ctx) => {
		const ref = await planning(ctx, repo);
		await refused(ref.text({ path: `${repo}/secret.txt` }, ctx), "forbidden");
		await refused(ref.text({ path: `${repo}/openspec/../secret.txt` }, ctx), "forbidden");
	});
});

it("says plainly that a folder has none, and why a store can't be read", async () => {
	await as(owner, async (ctx) => {
		const none = await planning(ctx, join(base, "empty"));
		await until(none.read, (read) => read.kind === "none", within("no OpenSpec", ctx));
		const lost = join(base, "lost");
		await put(lost, { "openspec/config.yaml": "store: no-such-store\n" });
		const problem = await until(
			(await planning(ctx, lost)).read,
			(read) => read.kind === "problem",
			within("the problem", ctx),
		);
		assert.match(problem.kind === "problem" ? problem.message : "", /no-such-store/);
	});
});

it("shows a session's Viewer its folders alone, and an outsider nothing", async () => {
	const viewer = await person(t, { name: "Vera", in: [home], role: "viewer" }, context);
	const outsider = await person(t, { name: "Otto" }, context);
	await as(viewer, async (ctx) => {
		const read = (await until(
			(
				await planning(ctx, repo, session)
			).read,
			ready,
			within("the project", ctx),
		)) as Project;
		assert.equal(read.changes.length, 2);
		const elsewhere = await planning(ctx, join(base, "lost"), session);
		await until(elsewhere.read, (now) => now.kind !== "ready", within("nothing outside", ctx));
		await refused(elsewhere.text({ path: join(base, "lost/openspec/config.yaml") }, ctx), "forbidden");
		await refused(ctx.get(AllProjects, { workspace: session, machine }), "forbidden");
	});
	await as(outsider, async (ctx) => {
		await refused(planning(ctx, repo), "forbidden");
		await refused(ctx.get(AllProjects, { workspace: pi, machine }), "forbidden");
	});
});

it("reads only what changed, tells only what differs, and keeps up with a steady stream of changes", async () => {
	const programs: string[] = [];
	const real = new NodeExecutionEnv({ cwd: base });
	const env = new Proxy(real, {
		get: (on, name) => {
			const value = Reflect.get(on, name);
			if (typeof value !== "function") return value;
			return (...args: unknown[]) => {
				if (name === "exec") programs.push((args[0] as string[]).slice(0, 2).join(" "));
				return value.apply(on, args);
			};
		},
	});
	const told: ProjectRead[] = [];
	const following = await followProject(
		{
			reach: async () => ({ env, home: "/nobody" }),
			folder: repo,
			allowed: () => true,
			tell: (read) => told.push(read),
		},
		context,
	);
	const settled = () => new Promise((resolve) => setTimeout(resolve, 900));
	try {
		await settled();
		assert.equal(told.length, 1, "the read after the watchers started found the same");
		programs.length = 0;
		// The main folder's copy is behind the worktree's: nobody is shown it.
		const behind = "openspec/changes/dev-2-pay/tasks.md";
		await put(repo, { [behind]: "## 1. All\n- [ ] a\n- [ ] b2\n" });
		await settled();
		assert.equal(told.length, 1);
		assert.deepEqual(programs, [], "no openspec, no git for a file's change");
		// Saved every 100 ms: read at least once a second all the same.
		for (let saved = 0; saved < 20; saved++) {
			await put(repo, { "openspec/changes/dev-1-login/notes.md": `${saved}` });
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		assert.ok(told.length > 1, "told while the files still change");
	} finally {
		await following.stop();
		await rm(join(repo, "openspec/changes/dev-1-login/notes.md"));
		run(repo, "git", "checkout", "-q", "--", "openspec");
	}
});

it("ends up with what a fresh read finds, whatever changed", async () => {
	// Below a folder named as OpenSpec's own, which is no reason to miss anything.
	const at = join(base, "openspec/yard");
	const tree = join(at, ".worktrees/dev-7-fence");
	const change = (name: string) => `openspec/changes/${name}`;
	await put(at, { "README.md": "# Yard\n", ".gitignore": ".worktrees/\n" });
	run(at, "git", "init", "-q", "-b", "main");
	run(at, "git", "add", "-A");
	run(at, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start");
	const real = new NodeExecutionEnv({ cwd: base });
	const options = () => ({ home: "/nobody", allowed: () => true, known: nothingKnown() });
	const follow = async (folder: string) => {
		const heard: { last?: ProjectRead } = {};
		const following = await followProject(
			{
				reach: async () => ({ env: real, home: "/nobody" }),
				folder,
				allowed: () => true,
				tell: (read) => {
					heard.last = read;
				},
			},
			context,
		);
		return { heard, following };
	};
	const main = await follow(at);
	let linked: Awaited<ReturnType<typeof follow>> | undefined;
	const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	/** Does `what`, then waits for the followers to say what a read from nothing says. */
	const same = async (name: string, what: () => Promise<unknown> | unknown) => {
		await what();
		for (const [folder, one] of [[at, main] as const, ...(linked === undefined ? [] : [[tree, linked] as const])]) {
			let fresh: ProjectRead | undefined;
			for (let tries = 0; tries < 25; tries++) {
				await pause(200);
				fresh = (await readProject(real, folder, options(), context)).read;
				if (JSON.stringify(one.heard.last) === JSON.stringify(fresh)) break;
			}
			assert.deepEqual(one.heard.last, fresh, `${name} (${folder === at ? "main folder" : "worktree"})`);
		}
	};
	try {
		await same("only the folder", () => mkdir(join(at, "openspec")));
		await pause(600);
		await same("a first change, no config", () => put(at, { [`${change("a")}/proposal.md`]: "# A\n" }));
		assert.ok(main.heard.last !== undefined && ready(main.heard.last) && main.heard.last.changes.length === 1);
		await same("a config", () => put(at, { "openspec/config.yaml": "schema: spec-driven\n" }));
		await same("a spec named archive", () => put(at, { "openspec/specs/archive/spec.md": "# one\n" }));
		await same("it edited", () => put(at, { "openspec/specs/archive/spec.md": "# one, longer\n" }));
		await same("a folder named archive in a change", () => put(at, { [`${change("a")}/archive/old.md`]: "old\n" }));
		await same("a file in it edited", () => put(at, { [`${change("a")}/archive/old.md`]: "older\n" }));
		await same("an archive folder", () => mkdir(join(at, change("archive/2026-01-01-b")), { recursive: true }));
		await pause(600);
		await same("its tasks later", () =>
			put(at, { [`${change("archive/2026-01-01-b")}/tasks.md`]: "- [x] a\n- [ ] b\n" }),
		);
		await same("them edited", () =>
			put(at, { [`${change("archive/2026-01-01-b")}/tasks.md`]: "- [x] a\n- [x] b\n" }),
		);
		await same("a change renamed", () => rename(join(at, change("a")), join(at, change("dev-7-fence"))));
		await same("a worktree added", () => {
			run(at, "git", "add", "-A");
			run(at, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "more");
			run(at, "git", "worktree", "add", "-q", tree, "-b", "other");
		});
		assert.ok(main.heard.last !== undefined && ready(main.heard.last) && main.heard.last.worktrees === 2);
		const other = join(at, ".worktrees/spare");
		run(at, "git", "worktree", "move", tree, other);
		run(at, "git", "worktree", "move", other, tree);
		linked = await follow(tree);
		await same("another branch there", () => run(tree, "git", "switch", "-q", "-c", "anna/dev-7-fence"));
		await same("a tick there", () => put(tree, { [`${change("dev-7-fence")}/tasks.md`]: "- [x] a\n" }));
		await same("archived there", () =>
			rename(join(tree, change("dev-7-fence")), join(tree, change("archive/2026-01-02-dev-7-fence"))),
		);
		await same("all of it put back", () => {
			run(tree, "git", "clean", "-qfd");
			run(tree, "git", "checkout", "-q", "--", ".");
		});
		await linked.following.stop();
		linked = undefined;
		await same("the worktree gone", () => run(at, "git", "worktree", "remove", "--force", tree));
	} finally {
		await linked?.following.stop();
		await main.following.stop();
	}
});

it("leaves a watcher that can't start alone for a while, whatever else changes", async () => {
	const starts: string[] = [];
	const real = new NodeExecutionEnv({ cwd: base });
	const env = new Proxy(real, {
		get: (on, name) => {
			const value = Reflect.get(on, name);
			if (typeof value !== "function") return value;
			if (name !== "watch") return value.bind(on);
			return async (targets: { path: string }[], ...rest: unknown[]) => {
				const archive = targets[0]!.path.endsWith("/archive");
				starts.push(archive ? "archive" : "other");
				if (archive) return { ok: false, error: new Error("no") };
				return value.call(on, targets, ...rest);
			};
		},
	});
	let told = 0;
	const following = await followProject(
		{ reach: async () => ({ env, home: "/nobody" }), folder: repo, allowed: () => true, tell: () => told++ },
		context,
	);
	try {
		for (let saved = 0; saved < 4; saved++) {
			await new Promise((resolve) => setTimeout(resolve, 600));
			await put(repo, { "openspec/changes/dev-1-login/notes.md": `${saved}` });
		}
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.ok(told > 2, "the others still follow");
		assert.deepEqual(starts.sort(), ["archive", "other", "other"]);
	} finally {
		await following.stop();
		await rm(join(repo, "openspec/changes/dev-1-login/notes.md"));
	}
});

it("pins changes to a chat for everyone in it, by whoever may write there", async () => {
	const chat = sessionOf(session);
	const pin = { machine, main: repo, folder: worktree, name: "dev-2-pay" };
	const viewer = await person(t, { name: "Vito", in: [home], role: "viewer" }, context);
	const outsider = await person(t, { name: "Olga" }, context);
	await as(owner, async (ctx) => {
		const ref = await ctx.get(Pins, { session: chat });
		await until(ref.mayPin, (may) => may, within("the owner may pin", ctx));
		await ref.pin(pin, ctx);
		await ref.pin({ ...pin, name: "dev-1-login" }, ctx);
		// Again, from another folder: it stays the one it was.
		await ref.pin({ ...pin, folder: repo }, ctx);
		await until(ref.pins, (pins) => pins.length === 2, within("two pins", ctx));
		assert.deepEqual(ref.pins.value[0], pin);
	});
	await as(viewer, async (ctx) => {
		const ref = await ctx.get(Pins, { session: chat });
		await until(ref.pins, (pins) => pins.length === 2, within("the same pins", ctx));
		assert.equal(ref.mayPin.value, false);
		await refused(ref.pin({ ...pin, name: "x" }, ctx), "forbidden");
		await refused(ref.unpin({ machine, main: repo, name: "dev-2-pay" }, ctx), "forbidden");
	});
	await as(outsider, async (ctx) => {
		await refused(ctx.get(Pins, { session: chat }), "forbidden");
	});
	await as(owner, async (ctx) => {
		const ref = await ctx.get(Pins, { session: chat });
		await ref.unpin({ machine, main: repo, name: "dev-2-pay" }, ctx);
		await until(ref.pins, (pins) => pins.length === 1, within("one pin", ctx));
	});
});

it("reads a network drive by its files alone: nothing watched, no openspec run", async () => {
	const programs: string[] = [];
	const local = new NodeExecutionEnv({ cwd: base });
	const remote = new Proxy(local, {
		get: (env, name) => {
			if (name !== "exec") {
				const value = Reflect.get(env, name);
				return typeof value === "function" ? value.bind(env) : value;
			}
			return async (argv: string[], options: { onOutput?: (...args: unknown[]) => void }) => {
				programs.push(argv[0]!);
				options.onOutput?.("fuse\n", context, { stream: "stdout" });
				return { ok: true, value: { exitCode: 0 } };
			};
		},
	});
	const options = { home: "/nobody", allowed: () => true, known: nothingKnown() };
	const { read, watch } = await readProject(remote, join(worktree, "openspec/specs"), options, context);
	assert.deepEqual(watch, {});
	assert.deepEqual(programs, ["stat"]);
	assert.ok(ready(read));
	assert.equal(read.live, false);
	assert.equal(read.root, worktree);
	const states = read.changes.map(({ name, done, total, artifacts }) => [
		name,
		`${done}/${total}`,
		artifacts.map(({ state }) => state).join(),
	]);
	assert.deepEqual(states.sort(), [
		["dev-1-login", "0/0", "empty,ready,ready,ready"],
		["dev-2-pay", "1/2", "done,done,done,done"],
	]);
	assert.equal(read.archived.length, 1);
});

it("finds Pi Roam's own projects, each once", async () => {
	await as(owner, async (ctx) => {
		const ref = await ctx.get(AllProjects, { workspace: pi, machine });
		const found = await until(
			ref.found,
			({ projects, looking }) => !looking && projects.some(({ folder }) => folder === repo),
			within("the projects", ctx),
		);
		const mine = found.projects.filter(({ folder }) => folder.startsWith(base));
		assert.deepEqual(
			mine.map(({ name, read }) => [name, read.kind === "ready" ? read.changes.length : read.message]),
			[["shop", 2]],
		);
	});
});

/** Every file below `folder` with its text, git's own bookkeeping left out. */
async function everything(folder: string): Promise<Record<string, string>> {
	const found: Record<string, string> = {};
	for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
		const path = join(entry.parentPath, entry.name);
		if (entry.isFile() && !path.includes("/.git/")) found[path] = await readFile(path, "utf8");
	}
	return found;
}
