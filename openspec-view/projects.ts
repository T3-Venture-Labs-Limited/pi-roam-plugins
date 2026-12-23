// `AllProjects` on the server: every OpenSpec project of a machine, found in Pi Roam's own projects, the stores
// registered with `openspec` and the folders people chose (`FoldersKind`; each itself and the folders right in it), each
// followed while somebody looks. A project found by several folders (its worktrees, the code whose changes are kept in
// a store) shows once. The whole disk is never searched.

import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type IdOf,
	invalid,
	isChordError,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	SelectionList,
	sleep,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project as CodingProject } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	callerOfPrincipal,
	givesTo,
	OneThing,
	ServerRuntime,
	serveSelections,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeAccess } from "@earendil-works/pi-roam/v1/server/files";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	AllProjects,
	FIRST_FOLDERS,
	Folders,
	FoldersKind,
	type Found,
	type ListedProject,
	type Project,
	type ProjectRead,
} from "./contract.ts";
import { Feed } from "./feed.ts";
import { followed } from "./followed.ts";
import { messages } from "./messages.ts";
import { nameOf } from "./paths.ts";
import { openspecPlugin } from "./plugin.ts";
import { foldersIn } from "./reader.ts";
import { each, openspec } from "./run.ts";

/** The chosen folders, as stored. */
const Chosen = openspecPlugin.thingValue(FoldersKind, "chosen", { version: 1, schema: Folders, empty: FIRST_FOLDERS });

/** Every project of Pi Roam's coding app. */
const CodingProjects = openspecPlugin.selection("projects", {
	kinds: [CodingProject],
	depth: "everything",
	sort: [],
});

/** Projects read at once. */
const AT_ONCE = 4;

/** Serves `FoldersKind` and `AllProjects` on `host`. */
export function serveProjects(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [CodingProjects]);
	thingServer(host, FoldersKind, {
		values: [Chosen],
		implement: ({ thing, self }) => {
			const folders = Chosen.at(self, thing);
			return {
				folders: () => folders.value,
				setFolders: ({ folders: next }, ctx) =>
					folders.update(() => [...new Set(next.map((each) => each.trim()).filter((each) => each !== ""))], ctx),
			};
		},
	});
	host.serve(
		AllProjects,
		({ workspace, machine }, _principal, { kind }, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			let again: (() => Promise<void>) | undefined;
			return {
				found: self.follow(
					followed<Found>(
						() => runtime.value.host,
						"the projects",
						async (root, tell) => {
							const at = await reachMachine(things, keep.value, workspace, machine, root);
							if (at === undefined)
								throw invalid("args", "openspec: the machine can't be reached", {
									message: messages.message("unreachable"),
								});
							const list = new Listing(at, { machine, kind }, tell, root);
							const thing = await until(
								(await root.get(OneThing, { kind: FoldersKind.name })).thing,
								(id) => id !== "",
								root,
							);
							const pi = await things.pi({}, root);
							const chosen = await root.get(FoldersKind.contract, { workspace: pi, thing: thing as FoldersId });
							const folders = await chosen.folders!.watch(root);
							const look = async () => list.look([...(await codingFolders(machine, root)), ...folders.value]);
							again = look;
							folders.start(look);
							tell({ projects: [], looking: true, noCli: false });
							void look().catch((error: unknown) => reportError("openspec: looking for projects", error, root));
							return async () => {
								again = undefined;
								await folders.stop();
								await list.stop();
							};
						},
					),
				),
				refresh: async () => {
					await again?.();
					return null;
				},
			};
		},
		{
			admit: (params, principal, self) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				const answers = givesTo(self, params.workspace, caller);
				return self.derive([placeAccess(params, caller, self), answers], ([access, given]) =>
					access.kind === "none"
						? deny(access.denial.text, access.denial.message)
						: access.kind === "read"
							? NEEDS_USE
							: allow({ kind: given[params.machine]!.kind }),
				);
			},
		},
	);
}

/** The folders thing's id. */
type FoldersId = IdOf<typeof FoldersKind>;

const NOT_A_PERSON = deny("openspec: for people; agents use the openspec command");
const NEEDS_USE = deny("openspec: only people who may use this machine see its projects", messages.message("needsUse"));

/** The start folders of Pi Roam's coding projects on `machine`. */
async function codingFolders(machine: MachineId, root: Ctx<PiRoamPrincipal>): Promise<string[]> {
	const list = await projectList(root);
	const rows = await list.list.watch(root);
	try {
		while (rows.value.moreAfter) await list.more(root);
		const folders = await each(rows.value.rows, AT_ONCE, async ({ row }) => {
			// The Selection lists this workspace kind alone: each row's key is a workspace's id.
			const { location } = await nearestDefaults(row as WorkspaceId, root);
			return location?.kind === "folder" && location.location.machine === machine ? [location.location.folder] : [];
		});
		return folders.flat();
	} finally {
		await rows.stop();
		list.release();
	}
}

/** The coding projects' list; denied as unknown for a moment while the plugin loads, before the things layer has it. */
async function projectList(root: Ctx<PiRoamPrincipal>): Promise<Reference<typeof SelectionList>> {
	const screen = openspecPlugin.id("projects");
	for (;;) {
		try {
			return await root.get(SelectionList, { screen, selection: CodingProjects.name, workspace: PI_WORKSPACE });
		} catch (error) {
			if (!isChordError(error, "forbidden")) throw error;
			await sleep(50, root);
		}
	}
}

/** A machine as `Feed` names it. */
type OnMachine = { readonly machine: MachineId; readonly kind: KindName };

/** One folder followed: what it is now. */
type Entry = {
	readonly folder: string;
	read?: ProjectRead;
	refresh?: () => Promise<unknown>;
	stop?: () => Promise<void>;
};

/** The projects found, followed, and told as one list. */
class Listing {
	readonly #at: MachineHost;
	readonly #machine: OnMachine;
	readonly #tell: (found: Found) => void;
	readonly #ctx: Ctx<PiRoamPrincipal>;
	readonly #entries = new Map<string, Entry>();
	#looking = 0;
	#stopped = false;

	constructor(at: MachineHost, machine: OnMachine, tell: (found: Found) => void, ctx: Ctx<PiRoamPrincipal>) {
		this.#at = at;
		this.#machine = machine;
		this.#tell = tell;
		this.#ctx = ctx;
	}

	/** Looks in `folders` (and the stores) again: new ones followed, ones gone followed no more, the rest read anew. */
	async look(folders: readonly string[]): Promise<void> {
		this.#looking++;
		this.#told();
		try {
			const wanted = await this.#candidates(folders);
			for (const [folder, entry] of this.#entries)
				if (!wanted.includes(folder)) {
					this.#entries.delete(folder);
					await entry.stop?.();
				}
			await each(wanted, AT_ONCE, (folder) => this.#follow(folder));
		} finally {
			this.#looking--;
			this.#told();
		}
	}

	async stop(): Promise<void> {
		this.#stopped = true;
		await Promise.all([...this.#entries.values()].map((entry) => entry.stop?.()));
	}

	async #follow(folder: string): Promise<void> {
		if (this.#stopped) return;
		const known = this.#entries.get(folder);
		if (known !== undefined) {
			await known.refresh?.();
			return;
		}
		const entry: Entry = { folder };
		this.#entries.set(folder, entry);
		const feed = await this.#ctx.get(Feed, { ...this.#machine, folder });
		const watch = await feed.read.watch(this.#ctx);
		const heard = (read: ProjectRead) => {
			entry.read = read;
			this.#told();
		};
		entry.refresh = () => feed.refresh(this.#ctx);
		entry.stop = async () => {
			await watch.stop();
			feed.release();
		};
		heard(watch.value);
		watch.start(async (call) => {
			if (call.kind === "value") heard(call.value);
		});
		// Taken out of the list while it was read a first time.
		if (this.#stopped || this.#entries.get(folder) !== entry) await entry.stop();
	}

	/** The folders with an OpenSpec of their own: each of `folders`, the folders right in it, and the stores. */
	async #candidates(folders: readonly string[]): Promise<string[]> {
		const { env, home } = this.#at;
		const full = folders.map((folder) =>
			(folder === "~" || folder.startsWith("~/") ? `${home}${folder.slice(1)}` : folder).replace(/(.)\/+$/, "$1"),
		);
		const inside = await each(full, AT_ONCE, async (folder) =>
			(await foldersIn(env, folder, this.#ctx)).map((name) => `${folder}/${name}`),
		);
		const all = [...new Set([...full, ...inside.flat(), ...(await this.#stores())])];
		const own = await each(all, 16, async (folder) => {
			const found = await env.fileInfo(`${folder}/openspec`, this.#ctx);
			return found.ok && found.value.kind === "directory";
		});
		return all.filter((_folder, at) => own[at]);
	}

	/** The stores registered with `openspec`. */
	async #stores(): Promise<string[]> {
		try {
			const answer = await openspec(this.#at.env, ["store", "list", "--json"], this.#at.home, this.#ctx);
			if (answer.kind === "noCli") return [];
			const { stores } = answer.value as { stores?: { root?: string }[] };
			return (stores ?? []).flatMap(({ root }) => (root === undefined ? [] : [root]));
		} catch {
			// An `openspec` without stores.
			this.#ctx.abortSignal?.throwIfAborted();
			return [];
		}
	}

	#told(): void {
		if (this.#stopped) return;
		const entries = [...this.#entries.values()];
		this.#tell({
			projects: listed(entries),
			looking: this.#looking > 0,
			noCli: entries.length > 0 && entries.every(({ read }) => read?.kind === "noCli"),
		});
	}
}

/** `entries` as the app lists them: each project once, by name, those that can't be read by their folder's. */
export function listed(entries: readonly { readonly folder: string; readonly read?: ProjectRead }[]): ListedProject[] {
	const rows: ListedProject[] = [];
	const best = new Map<string, { readonly folder: string; readonly read: Project }>();
	for (const { folder, read } of entries) {
		if (read?.kind === "problem") rows.push({ folder, name: nameOf(folder), read });
		if (read?.kind !== "ready") continue;
		// Of a store and the code it is for, the code: its sessions start there. Of worktrees, the main folder.
		const rank = (one: { folder: string; read: Project }) =>
			(one.read.store !== "" ? 2 : 0) + (one.folder === one.read.main ? 1 : 0);
		const now = best.get(read.main);
		if (now === undefined || rank({ folder, read }) > rank(now)) best.set(read.main, { folder, read });
	}
	for (const { folder, read } of best.values())
		rows.push({
			folder,
			name: read.name,
			read: { kind: "ready", store: read.store, changes: read.changes, archived: read.archived.length },
		});
	return rows.sort((a, b) => a.name.localeCompare(b.name));
}
