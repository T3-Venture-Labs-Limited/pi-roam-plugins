// The OpenSpec plugin's contract: a project's changes as the page shows them (`Planning`), every project of the Pi
// (`AllProjects`), the folders those are looked for in (`FoldersKind`), and the app. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	int,
	KindName,
	lit,
	method,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { openspecPlugin } from "./plugin.ts";
import { PROJECT_FOLDERS } from "./profile.ts";

export { messages };

/** The OpenSpec app: every project's changes. */
export const OpenSpecApp = openspecPlugin.app("app");

/** A full path on the project's machine. */
const Path = str({ min: 1, max: 4096 });

/**
 * Where one file of a change stands: written (`done`), not written yet (`ready`), waiting for an earlier file
 * (`blocked`), left out on purpose (`skipped`), or there with nothing in it (`empty`: OpenSpec itself calls that done).
 */
export const ArtifactState = oneOf("done", "ready", "blocked", "skipped", "empty");

/** Where one file of a change stands (see `ArtifactState`). */
export type ArtifactState = Static<typeof ArtifactState>;

/** One file a change is planned with: its id in the schema (`proposal`), where it is written (`specs/**\/*.md`), its state. */
export const Artifact = obj({ id: str(), output: str(), state: ArtifactState });

/** One file a change is planned with (see `Artifact`). */
export type Artifact = Static<typeof Artifact>;

/**
 * An open change: its folder (`path`) and the OpenSpec root holding it (`root`), the worktree its numbers come from
 * (`worktree`: `""` for the main folder), its files, its ticked tasks and all of them, when a file of it last changed
 * (`stamp` differs whenever one did: what was read of it before is out of date then, and only then), and whether it is
 * the one the asked worktree is for (`own`).
 */
export const Change = obj({
	name: str(),
	path: Path,
	root: Path,
	worktree: str(),
	artifacts: arr(Artifact),
	done: int({ min: 0 }),
	total: int({ min: 0 }),
	modified: int({ min: 0 }),
	stamp: str(),
	own: bool(),
});

/** An open change (see `Change`). */
export type Change = Static<typeof Change>;

/** An archived change: its folder's name (`id`), its name and the day it was archived (`""`: none in its name). */
export const Archived = obj({
	id: str(),
	name: str(),
	date: str(),
	path: Path,
	artifacts: arr(Artifact),
	done: int({ min: 0 }),
	total: int({ min: 0 }),
	stamp: str(),
});

/** An archived change (see `Archived`). */
export type Archived = Static<typeof Archived>;

/** A main spec: its capability (`identity/user-auth`), its file, and its `stamp` (see `Change`). */
export const Spec = obj({ name: str(), path: Path, stamp: str() });

/** A main spec (see `Spec`). */
export type Spec = Static<typeof Spec>;

/**
 * A project's OpenSpec: its name, the root its folder leads to, the main checkout's root (`main`), the store it came
 * from (`""`: none), how many worktrees were read, its open changes (newest first), archived ones (newest first) and
 * main specs; `live`: it is read again whenever a file changes (else, on a network drive, only when asked); `commands`: the `/opsx-…` commands are installed in the asked folder.
 */
export const Project = obj({
	kind: lit("ready"),
	name: str(),
	root: Path,
	main: Path,
	store: str(),
	worktrees: int({ min: 0 }),
	commands: bool(),
	changes: arr(Change),
	archived: arr(Archived),
	specs: arr(Spec),
	live: bool(),
});

/** A project's OpenSpec (see `Project`). */
export type Project = Static<typeof Project>;

/** OpenSpec, or the machine, says why the changes can't be read: its words, and what it says to do. */
export const Problem = obj({ kind: lit("problem"), message: str(), fix: str() });

/** What a folder's OpenSpec is: a project, none, the `openspec` command missing, or a problem. */
export const ProjectRead = union([obj({ kind: lit("none") }), obj({ kind: lit("noCli") }), Problem, Project]);

/** What a folder's OpenSpec is (see `ProjectRead`). */
export type ProjectRead = Static<typeof ProjectRead>;

/** A file's text, or why there is none to show here: not text, or too large. */
export const FileText = union([obj({ kind: lit("text"), text: str() }), obj({ kind: lit("other") })]);

/** One thing OpenSpec's own check found. */
export const Issue = obj({ level: str(), message: str() });

/** What OpenSpec's own check of a change says. */
export const Checked = obj({ valid: bool(), issues: arr(Issue) });

/** What OpenSpec's own check of a change says (see `Checked`). */
export type Checked = Static<typeof Checked>;

/**
 * The OpenSpec project of folder `folder` on a machine, for a person who reaches the machine at `workspace` (a session,
 * or the Pi for the app): read again whenever its files change while somebody looks. A person with Read alone sees
 * only what lies in the place's folders.
 */
export const Planning = openspecPlugin.remote("planning", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId, folder: Path },
	hostAddress: () => Server(),
	admission: obj({ access: oneOf("use", "read"), kind: KindName }),
	state: { read: ProjectRead },
	methods: {
		/** Reads the project again. */
		refresh: method(),
		/** The files of the change folder `path`, relative to it. */
		files: method(obj({ path: Path }), arr(str())),
		/** The text of file `path` of an OpenSpec folder. */
		text: method(obj({ path: Path }), FileText),
		/** Runs OpenSpec's check on the change folder `path`. Changes nothing. */
		check: method(obj({ path: Path }), Checked),
		/** Whether the `/opsx-…` commands are installed in folder `folder`. */
		commands: method(obj({ folder: Path }), bool()),
	},
});

/** A project in the app's list: the folder it was found by (where its sessions start) and what is there. */
export const ListedProject = obj({
	folder: Path,
	name: str(),
	read: union([Problem, obj({ kind: lit("ready"), store: str(), changes: arr(Change), archived: int({ min: 0 }) })]),
});

/** A project in the app's list (see `ListedProject`). */
export type ListedProject = Static<typeof ListedProject>;

/** Every project found, by name; `looking`: more may come. `noCli`: the `openspec` command is missing. */
export const Found = obj({ projects: arr(ListedProject), looking: bool(), noCli: bool() });

/** Every project found (see `Found`). */
export type Found = Static<typeof Found>;

/**
 * Every OpenSpec project on a machine (This device, as the app asks): Pi Roam's own projects, registered stores and the
 * folders of `FoldersKind`, for a person with Use on the machine at `workspace` (the Pi), who reaches all its files
 * anyway. Each project shows once, however many of its folders were found.
 */
export const AllProjects = openspecPlugin.remote("projects", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({ kind: KindName }),
	state: { found: Found },
	methods: {
		/** Looks for projects again. */
		refresh: method(),
	},
});

/**
 * A change pinned to a chat: its name, the project's main root (`main`: with the name, which change it is) and the
 * folder it was pinned from (`folder`), whose worktree's own copy is the one to show.
 */
export const Pin = obj({ machine: MachineId, main: Path, folder: Path, name: str({ min: 1, max: 300 }) });

/** A change pinned to a chat (see `Pin`). */
export type Pin = Static<typeof Pin>;

/** The most changes pinned to one chat. */
export const PINS_MAX = 20;

/**
 * The changes pinned to session `session`, oldest first, for a person present in it; `mayPin`: they may write to its
 * agents, so they may pin and unpin. What a change is now is read from its project (`Planning`), as the reader may.
 */
export const Pins = openspecPlugin.remote("pins", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { pins: arr(Pin), mayPin: bool() },
	methods: {
		/** Pins a change; one pinned already stays where it is. */
		pin: method(Pin),
		/** Unpins the change `name` of the project `main`. */
		unpin: method(obj({ machine: MachineId, main: Path, name: str({ min: 1, max: 300 }) })),
	},
});

/** The most folders looked in. */
export const FOLDERS_MAX = 50;

/** The folders projects are looked for in: full paths, or from the home folder (`~/projects`). */
export const Folders = arr(str({ min: 1, max: 4096 }), { max: FOLDERS_MAX });

/** Where projects are looked for, one per Pi: each folder itself and the folders right in it. */
export const FoldersKind = openspecPlugin.thing("folders", {
	version: 1,
	state: { folders: Folders },
	methods: { setFolders: method(obj({ folders: Folders })) },
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["folders"], atLeast: admin },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setFolders"], atLeast: admin },
	},
	seed: { name: "OpenSpec projects", input: {} },
});

/** Where projects are looked for until somebody says otherwise. */
export const FIRST_FOLDERS: Static<typeof Folders> = [...PROJECT_FOLDERS];
