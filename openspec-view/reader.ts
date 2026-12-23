// Reading a folder's OpenSpec: `openspec` says which root the folder leads to (its own, a parent's, a store's), git
// which worktrees the project has, and the changes are read from each of them (`pick.ts` says which copy counts). The
// state of a change's files is `openspec`'s own answer, but for a file with nothing in it; an archived change, which
// `openspec` answers nothing for, goes by the files that are there. Nothing here writes.
//
// A folder on a network drive is read sparingly: each look at a file there takes a good part of a second, `openspec`
// half a minute, and watching it would keep the whole drive busy. So nothing is watched and `openspec` isn't run: the
// files say what they can, and the project is read again only when asked (`live: false`).

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Archived, Artifact, ArtifactState, Change, Project, ProjectRead, Spec } from "./contract.ts";
import { matches, nameOf } from "./paths.ts";
import { type ArchivedCopy, archivedName, type Copy, isFor, pickArchived, pickOpen } from "./pick.ts";
import { each, git, openspec, run } from "./run.ts";
import { countTasks } from "./tasks.ts";

/** What a read found, and what to watch for it to change. */
export type Read = { readonly read: ProjectRead; readonly watch: Watch };

/** What to watch, by watcher: each looks through what it watches at a change of its own alone. */
export type Watch = Readonly<Record<string, readonly WatchTarget[]>>;

/** A file or folder to watch. */
export type WatchTarget = {
	readonly path: string;
	readonly recursive?: boolean;
};

/** Which paths may be read (a person with Read alone: those in the place's folders), and what earlier reads answered. */
export type ReadOptions = {
	readonly home: string;
	readonly allowed: (path: string) => boolean;
	readonly known: Known;
};

/**
 * What earlier reads of one folder found, so the next one looks only at what changed since: the project's root and its
 * checkouts (`openspec` and git, a tenth of a second and more), and by folder the tasks of each copy, each change as it
 * was shown, each archived one and the main specs. `forget` drops what a change of files touched. `states` stays: it is
 * `openspec`'s answer by what that depends on.
 */
export type Known = {
	where?: Where;
	readonly tasks: Map<string, { readonly done: number; readonly total: number }>;
	readonly changes: Map<string, Looked>;
	readonly archived: Map<string, Archived>;
	readonly specs: Map<string, Spec[]>;
	readonly states: Map<string, { readonly key: string; readonly artifacts: readonly Artifact[] }>;
};

/** Where a folder leads: its root's checkouts, or why there is none. */
type Where =
	| { readonly kind: "no"; readonly read: ProjectRead; readonly remote: boolean }
	| { readonly kind: "remote"; readonly root: string }
	| {
			readonly kind: "root";
			readonly root: string;
			readonly store: string;
			/** The project's checkouts and git's own folder; none known since a worktree came or went. */
			readonly git: Repository | undefined;
	  };

/** A project's checkouts, git's own folder of it (none outside git), and the files saying each worktree's branch. */
type Repository = {
	readonly checkouts: readonly Checkout[];
	readonly common: string | undefined;
	readonly heads: readonly string[];
};

/** Nothing known yet. */
export function nothingKnown(): Known {
	return { tasks: new Map(), changes: new Map(), archived: new Map(), specs: new Map(), states: new Map() };
}

/** Drops from `known` what a change at `paths` touched (a folder's covers all below it); all of it without `paths`. */
export function forget(known: Known, paths: Iterable<string> | undefined): void {
	if (paths === undefined) {
		known.where = undefined;
		forgetFolders(known, undefined);
		known.states.clear();
		return;
	}
	for (const path of paths) {
		forgetFolders(known, path);
		const { where } = known;
		// Where there was none, anything may be the start of one.
		if (where?.kind !== "root") {
			known.where = undefined;
			continue;
		}
		const roots = [where.root, ...(where.git?.checkouts.map(({ root }) => root) ?? [])].map(
			(root) => `${root}/openspec`,
		);
		if (roots.some((root) => path === root || path === `${root}/config.yaml` || path === `${root}/config.yml`)) {
			// Another store, or another schema, by which every change is planned.
			known.where = undefined;
			known.changes.clear();
			known.states.clear();
		} else if (!roots.some((root) => path.startsWith(`${root}/`))) known.where = { ...where, git: undefined };
	}
}

/**
 * Drops from `known` what may have changed at `targets` before they were watched: their files and the checkouts, not
 * where the project is, which was asked a moment ago.
 */
export function forgetUnwatched(known: Known, targets: readonly WatchTarget[]): void {
	for (const { path } of targets) forgetFolders(known, path);
	if (known.where?.kind === "root") known.where = { ...known.where, git: undefined };
}

/** Drops what was read of the folders at, above or below `path`; of all of them without it. */
function forgetFolders(known: Known, path: string | undefined): void {
	for (const each of [known.tasks, known.changes, known.archived, known.specs])
		for (const folder of each.keys())
			if (path === undefined || folder === path || folder.startsWith(`${path}/`) || path.startsWith(`${folder}/`))
				each.delete(folder);
}

/** Files read at once, and `openspec` programs run at once. */
const READS = 16;
const PROGRAMS = 6;

/** Files read at once from a network drive. */
const SPARING = 3;

/** The files OpenSpec's usual schema plans a change with. */
const USUAL: readonly { readonly id: string; readonly output: string }[] = [
	{ id: "proposal", output: "proposal.md" },
	{ id: "specs", output: "specs/**/*.md" },
	{ id: "design", output: "design.md" },
	{ id: "tasks", output: "tasks.md" },
];

/** A checkout of the project: its OpenSpec root, its folder's name (`""`: the main one) and its branch. */
type Checkout = { readonly root: string; readonly worktree: string; readonly branch: string };

/** Folder `folder`'s OpenSpec on `env`. */
export async function readProject(
	env: ExecutionEnv,
	folder: string,
	options: ReadOptions,
	context: Context,
): Promise<Read> {
	const { known } = options;
	known.where ??= await whereOf(env, folder, options, context);
	const { where } = known;
	if (where.kind === "no")
		return {
			read: where.read,
			watch: where.remote ? {} : { files: [{ path: `${folder}/openspec`, recursive: true }] },
		};
	const { root } = where;
	if (!options.allowed(root))
		return {
			read: {
				kind: "problem",
				message: `This project's changes are kept in ${root}, outside this session's folders.`,
				fix: "",
			},
			watch: {},
		};
	if (where.kind === "remote") return { read: await sparing(env, folder, root, context), watch: {} };
	const { store } = where;
	const repository = where.git ?? (await checkoutsOf(env, root, context));
	known.where = { ...where, git: repository };
	const { common } = repository;
	const checkouts = repository.checkouts.filter((each) => each.root === root || options.allowed(each.root));
	const linked = checkouts.find((each) => each.root === root && each.worktree !== "");
	const [open, archived, specs, commands] = await Promise.all([
		each(checkouts, READS, (checkout) => openIn(env, checkout, known, context)),
		each(checkouts, READS, (checkout) => archivedIn(env, checkout, context)),
		specsIn(env, root, known, context),
		hasCommands(env, folder, context),
	]);
	const gone = archived.flat();
	const picked = pickOpen(open.flat(), gone, linked?.root);
	const changes = await each(picked, PROGRAMS, async (copy): Promise<Change> => {
		const looked = await planned(env, copy.path, copy.root, known, context);
		const { name, path, root: at, worktree, done, total } = copy;
		const own = linked !== undefined && isFor(linked.worktree, linked.branch, name);
		return { name, path, root: at, worktree, done, total, own, ...looked };
	});
	// Changes gone meanwhile.
	for (const path of known.states.keys()) if (!known.tasks.has(path)) known.states.delete(path);
	const main = checkouts.find((each) => each.worktree === "")?.root ?? root;
	const read: Project = {
		kind: "ready",
		name: store === "" ? nameOf(main) : store,
		root,
		main,
		store,
		worktrees: checkouts.length,
		commands,
		changes: changes.sort(
			(a, b) =>
				Number(b.own) - Number(a.own) || hourOf(b.modified) - hourOf(a.modified) || a.name.localeCompare(b.name),
		),
		archived: await each(pickArchived(gone), READS, (copy) => archivedChange(env, copy, known, context)),
		specs,
		live: true,
	};
	// Each open change by itself, so nothing is left out by its name; the archive, which holds most of the files, by a
	// watcher of its own: a change elsewhere has it look through none of them.
	const watch: Watch = {
		files: checkouts.flatMap(({ root: at }, index) => [
			{ path: `${at}/openspec` },
			{ path: `${at}/openspec/changes` },
			{ path: `${at}/openspec/specs`, recursive: true },
			...open[index]!.map(({ path }) => ({ path, recursive: true })),
		]),
		archive: checkouts.map(({ root: at }) => ({ path: `${at}/openspec/changes/archive`, recursive: true })),
		// A worktree added or removed, or on another branch.
		git:
			common === undefined || !options.allowed(common)
				? []
				: [{ path: `${common}/worktrees` }, ...repository.heads.map((path) => ({ path }))],
	};
	return { read, watch };
}

/** Where `folder` leads (see `Where`). */
async function whereOf(
	env: ExecutionEnv,
	folder: string,
	options: Pick<ReadOptions, "home">,
	context: Context,
): Promise<Where> {
	const remote = await onNetwork(env, folder, context);
	const located = remote ? await nearest(env, folder, options.home, context) : await locate(env, folder, context);
	if (located.kind !== "root") return { kind: "no", read: located, remote };
	const { root, store } = located;
	// A home folder's own OpenSpec is nobody else's: a scratch folder below it has none.
	if (root === options.home && folder !== options.home) return { kind: "no", read: { kind: "none" }, remote };
	if (remote) return { kind: "remote", root };
	return { kind: "root", root, store, git: undefined };
}

/** The hour of time `at`: changes worked on at once keep their places in the list, by name. */
function hourOf(at: number): number {
	return Math.floor(at / 3_600_000);
}

/** The file systems that reach over a network, as `stat -f` names them. */
const NETWORK = /^(fuse|nfs\d*|cifs|smb\d?|smbfs|9p|v9fs|ceph|afs|gluster|lustre|webdav|davfs)$/i;

/** Whether `folder` is on a network drive, as far as the machine says (Linux; elsewhere it is taken as local). */
export async function onNetwork(env: ExecutionEnv, folder: string, context: Context): Promise<boolean> {
	const out = await run(env, ["stat", "-f", "-c", "%T", folder], "/", context).catch(() => undefined);
	context.abortSignal?.throwIfAborted();
	return out?.exitCode === 0 && NETWORK.test(out.stdout.trim());
}

/** The nearest folder at or above `folder` with an OpenSpec of its own, looked for without `openspec`. */
async function nearest(env: ExecutionEnv, folder: string, home: string, context: Context) {
	for (let at = folder; at !== "" && at !== home; at = at.slice(0, at.lastIndexOf("/"))) {
		const config = await env.readTextFile(`${at}/openspec/config.yaml`, context);
		if (config.ok && /^store:/m.test(config.value))
			return {
				kind: "problem",
				message: "This folder is on a network drive and keeps its changes in an OpenSpec store.",
				fix: "Open a session in the store's own folder.",
			} as const;
		if (config.ok || (await foldersIn(env, `${at}/openspec`, context)).includes("changes"))
			return { kind: "root", root: at, store: "" } as const;
	}
	return { kind: "none" } as const;
}

/** The project of `root` on a network drive: one look at each change's folder, and its tasks. */
async function sparing(env: ExecutionEnv, folder: string, root: string, context: Context) {
	const changes = `${root}/openspec/changes`;
	// The files aren't looked at one by one: each read may have found any of them changed.
	const read = String(Date.now());
	const [names, ids, specs, commands] = await Promise.all([
		foldersIn(env, changes, context),
		foldersIn(env, `${changes}/archive`, context),
		foldersIn(env, `${root}/openspec/specs`, context),
		hasCommands(env, folder, context),
	]);
	const look = async (path: string) => {
		const listed = await env.listDir(path, context);
		const entries = listed.ok ? listed.value : [];
		const state = (name: string): ArtifactState => {
			const entry = entries.find((each) => each.name === name);
			if (entry === undefined) return "ready";
			return entry.kind === "file" && entry.size === 0 ? "empty" : "done";
		};
		return {
			artifacts: USUAL.map(({ id, output }) => ({ id, output, state: state(output.split("/")[0]!) })),
			modified: Math.round(Math.max(0, ...entries.map((entry) => entry.mtimeMs))),
			stamp: read,
			...(await tasksIn(env, path, context)),
		};
	};
	const open = await each(
		names.filter((name) => name !== "archive"),
		SPARING,
		async (name): Promise<Change> => {
			const path = `${changes}/${name}`;
			return { name, path, root, worktree: "", own: false, ...(await look(path)) };
		},
	);
	const copies = ids.map((id) => ({ id, root, ...archivedName(id) }));
	const archived = await each(pickArchived(copies), SPARING, async ({ id, name, date }): Promise<Archived> => {
		const path = `${changes}/archive/${id}`;
		const { modified: _modified, ...looked } = await look(path);
		return { id, name, date, path, ...looked };
	});
	return {
		kind: "ready",
		name: nameOf(root),
		root,
		main: root,
		store: "",
		worktrees: 1,
		commands,
		changes: open.sort((a, b) => hourOf(b.modified) - hourOf(a.modified) || a.name.localeCompare(b.name)),
		archived,
		specs: specs.sort().map((name) => ({ name, path: `${root}/openspec/specs/${name}/spec.md`, stamp: read })),
		live: false,
	} satisfies Project;
}

/** The root `folder` leads to, as `openspec` finds it, or why there is none. */
async function locate(env: ExecutionEnv, folder: string, context: Context) {
	const there = await env.exists(folder, context);
	if (!there.ok || !there.value) return { kind: "none" } as const;
	const answer = await openspec(env, ["list", "--json"], folder, context);
	if (answer.kind === "noCli") return answer;
	const { root, status } = answer.value as {
		root?: { path?: string; store_id?: string } | null;
		status?: { code?: string; message?: string; fix?: string }[];
	};
	if (typeof root?.path === "string") {
		const changes = await env.exists(`${root.path}/openspec`, context);
		if (!changes.ok || !changes.value) return { kind: "none" } as const;
		return { kind: "root", root: root.path, store: root.store_id ?? "" } as const;
	}
	const [why] = status ?? [];
	// No OpenSpec here or above it is no problem: most folders have none.
	if (why === undefined || why.code?.startsWith("no_") === true) return { kind: "none" } as const;
	return { kind: "problem", message: why.message ?? "", fix: why.fix ?? "" } as const;
}

/** Every checkout of the repository holding `root`, the main one first (outside git: `root` alone); git's own folder. */
async function checkoutsOf(env: ExecutionEnv, root: string, context: Context): Promise<Repository> {
	const alone = { checkouts: [{ root, worktree: "", branch: "" }], common: undefined, heads: [] };
	const [where, list] = await Promise.all([
		git(env, ["rev-parse", "--show-prefix", "--path-format=absolute", "--git-common-dir"], root, context),
		git(env, ["worktree", "list", "--porcelain"], root, context),
	]);
	if (where === undefined || list === undefined) return alone;
	const [prefix = "", common] = where.split("\n");
	const below = prefix.replace(/\/$/, "");
	const checkouts: Checkout[] = [];
	for (const [at, block] of list.trim().split("\n\n").entries()) {
		const lines = block.split("\n");
		const top = lines[0]?.replace(/^worktree /, "");
		if (top === undefined || lines.includes("bare") || lines.some((line) => line.startsWith("prunable"))) continue;
		checkouts.push({
			root: below === "" ? top : `${top}/${below}`,
			worktree: at === 0 ? "" : nameOf(top),
			branch: lines.find((line) => line.startsWith("branch "))?.replace("branch refs/heads/", "") ?? "",
		});
	}
	if (!checkouts.some((each) => each.root === root) || common === undefined) return alone;
	const heads = (await foldersIn(env, `${common}/worktrees`, context)).map((id) => `${common}/worktrees/${id}/HEAD`);
	return { checkouts, common, heads };
}

/** The names of the folders right in `path`, hidden ones left out; none where there is no such folder. */
export async function foldersIn(env: ExecutionEnv, path: string, context: Context): Promise<string[]> {
	const listed = await env.listDir(path, context);
	if (!listed.ok) return [];
	return listed.value.flatMap(({ name, kind }) => (kind === "directory" && !name.startsWith(".") ? [name] : []));
}

/** The open changes of `checkout`, their tasks counted. */
async function openIn(env: ExecutionEnv, { root, worktree, branch }: Checkout, known: Known, context: Context) {
	const names = (await foldersIn(env, `${root}/openspec/changes`, context)).filter((name) => name !== "archive");
	return each(names, READS, async (name): Promise<Copy & { path: string }> => {
		const path = `${root}/openspec/changes/${name}`;
		const tasks = known.tasks.get(path) ?? (await tasksIn(env, path, context));
		known.tasks.set(path, tasks);
		return { name, path, root, worktree, branch, ...tasks };
	});
}

/** The archived changes of `checkout`. */
async function archivedIn(env: ExecutionEnv, { root }: Checkout, context: Context): Promise<ArchivedCopy[]> {
	const ids = await foldersIn(env, `${root}/openspec/changes/archive`, context);
	return ids.map((id) => ({ id, root, ...archivedName(id) }));
}

/** Archived change `copy`: its tasks, and which of its files are there. */
async function archivedChange(
	env: ExecutionEnv,
	{ id, name, date, root }: ArchivedCopy,
	known: Known,
	context: Context,
): Promise<Archived> {
	const path = `${root}/openspec/changes/archive/${id}`;
	const before = known.archived.get(path);
	if (before !== undefined) return before;
	const files = await filesIn(env, path, context);
	const [tasks, { empty, stamp }] = await Promise.all([
		tasksIn(env, path, context),
		looksOf(env, path, files, context),
	]);
	const change = { id, name, date, path, artifacts: byFiles(files, empty), ...tasks, stamp };
	known.archived.set(path, change);
	return change;
}

/** The tasks of the change in `path`. */
async function tasksIn(env: ExecutionEnv, path: string, context: Context) {
	const text = await env.readTextFile(`${path}/tasks.md`, context);
	return countTasks(text.ok ? text.value : "");
}

/** The main specs of `root`, by name. */
async function specsIn(env: ExecutionEnv, root: string, known: Known, context: Context): Promise<Spec[]> {
	const folder = `${root}/openspec/specs`;
	const before = known.specs.get(folder);
	if (before !== undefined) return before;
	const files = (await filesIn(env, folder, context)).filter((file) => file.endsWith("/spec.md"));
	const specs = await each(files, READS, async (file): Promise<Spec> => {
		const path = `${folder}/${file}`;
		const info = await env.fileInfo(path, context);
		const stamp = info.ok ? stampOf([[file, info.value.size, info.value.mtimeMs]]) : "";
		return { name: file.slice(0, -"/spec.md".length), path, stamp };
	});
	known.specs.set(folder, specs);
	return specs;
}

/** Every file below `path`, relative to it, hidden ones left out. */
export async function filesIn(env: ExecutionEnv, path: string, context: Context): Promise<string[]> {
	const listed = await env.listFiles?.(path, { hidden: false, gitignore: false, maxEntries: 5_000 }, context);
	if (listed?.ok === true) return listed.value.entries.flatMap((entry) => (entry.kind === "file" ? [entry.path] : []));
	// An environment that can't list: walked a folder at a time.
	const here = await env.listDir(path, context);
	if (!here.ok) return [];
	const below = await each(here.value, READS, async ({ name, kind }) => {
		if (name.startsWith(".")) return [];
		if (kind === "directory")
			return (await filesIn(env, `${path}/${name}`, context)).map((file) => `${name}/${file}`);
		return kind === "file" ? [name] : [];
	});
	return below.flat().sort();
}

/** Whether the `/opsx-…` commands are installed in `folder`, where a session working there finds them. */
export async function hasCommands(env: ExecutionEnv, folder: string, context: Context): Promise<boolean> {
	const found = await env.exists(`${folder}/.pi/prompts/opsx-apply.md`, context);
	return found.ok && found.value;
}

/** What a look at an open change's folder found. */
type Looked = Pick<Change, "artifacts" | "modified" | "stamp">;

/** The files the open change in `path` is planned with, as `openspec` says, and when one of them last changed. */
async function planned(env: ExecutionEnv, path: string, root: string, known: Known, context: Context): Promise<Looked> {
	const same = known.changes.get(path);
	if (same !== undefined) return same;
	const [files, meta] = await Promise.all([
		filesIn(env, path, context),
		env.fileInfo(`${path}/.openspec.yaml`, context),
	]);
	const { empty, modified, stamp } = await looksOf(env, path, files, context);
	// What the answer depends on: which files there are, which are empty, and the change's schema. A ticked task is none.
	const key = JSON.stringify([files, empty, meta.ok ? meta.value.mtimeMs : 0]);
	const before = known.states.get(path);
	const artifacts =
		before?.key === key ? before.artifacts : await asked(env, nameOf(path), root, files, empty, context);
	known.states.set(path, { key, artifacts });
	const looked = { artifacts: [...artifacts], modified, stamp };
	known.changes.set(path, looked);
	return looked;
}

/** What `openspec status` says of change `name`; by the files that are there where it can't say. */
async function asked(
	env: ExecutionEnv,
	name: string,
	root: string,
	files: readonly string[],
	empty: readonly string[],
	context: Context,
): Promise<Artifact[]> {
	let rows: { id?: string; outputPath?: string; status?: string }[] | undefined;
	try {
		const answer = await openspec(env, ["status", "--change", name, "--json"], root, context);
		if (answer.kind === "json") rows = (answer.value as { artifacts?: typeof rows }).artifacts;
	} catch {
		context.abortSignal?.throwIfAborted();
	}
	if (rows === undefined) return byFiles(files, empty);
	return rows.flatMap(({ id, outputPath, status }): Artifact[] => {
		if (id === undefined || outputPath === undefined) return [];
		const state = STATES.find((each) => each === status) ?? "ready";
		return [
			{ id, output: outputPath, state: state === "done" && allEmpty(outputPath, files, empty) ? "empty" : state },
		];
	});
}

/** The states `openspec` answers. */
const STATES: readonly ArtifactState[] = ["done", "ready", "blocked", "skipped"];

/** The usual files, written, empty or not there. */
function byFiles(files: readonly string[], empty: readonly string[]): Artifact[] {
	return USUAL.map(({ id, output }) => {
		if (!files.some((file) => matches(output, file))) return { id, output, state: "ready" };
		return { id, output, state: allEmpty(output, files, empty) ? "empty" : "done" };
	});
}

/** Whether every file written as `output` says is empty. */
function allEmpty(output: string, files: readonly string[], empty: readonly string[]): boolean {
	const written = files.filter((file) => matches(output, file));
	return written.length > 0 && written.every((file) => empty.includes(file));
}

/** The most files of a change looked at one by one; of more, its planning files. */
const LOOKS_MAX = 400;

/**
 * A look at `files`, those of the change in `path`: the planning files (Markdown at the top or in `specs/`) with
 * nothing but spaces in them, when one of the files last changed, and their stamp.
 */
async function looksOf(env: ExecutionEnv, path: string, files: readonly string[], context: Context) {
	const plans = (file: string) => file.endsWith(".md") && (!file.includes("/") || file.startsWith("specs/"));
	const seen = files.length > LOOKS_MAX ? files.filter(plans) : files;
	const looks = await each(seen, READS, async (file) => {
		const info = await env.fileInfo(`${path}/${file}`, context);
		if (!info.ok) return { file, size: 0, at: 0, empty: false };
		const { size, mtimeMs: at } = info.value;
		if (!plans(file) || size > 64) return { file, size, at, empty: false };
		const text = size === 0 ? undefined : await env.readTextFile(`${path}/${file}`, context);
		return { file, size, at, empty: text === undefined || (text.ok && text.value.trim() === "") };
	});
	return {
		empty: looks.flatMap(({ file, empty }) => (empty ? [file] : [])),
		modified: Math.round(Math.max(0, ...looks.map(({ at }) => at))),
		stamp: stampOf([[files.length], ...looks.map(({ file, size, at }) => [file, size, at])]),
	};
}

/** A short text that differs when `facts` do (a file's name, size and time). */
function stampOf(facts: readonly (readonly (string | number)[])[]): string {
	let hash = 0xcbf29ce484222325n;
	for (const char of JSON.stringify(facts))
		hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n);
	return hash.toString(36);
}
