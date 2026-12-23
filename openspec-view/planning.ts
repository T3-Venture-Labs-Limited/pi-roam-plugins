// `Planning` on the server: one folder's OpenSpec for a person who reaches the machine there. Use reaches all of it (by the
// follower every such reader shares, `feed.ts`);
// Read only what lies in the place's folders (a store elsewhere is said to be out of reach). Every path a call names is
// checked the same way, and must lie in an `openspec` folder.

import {
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import {
	foldersNow,
	inFolders,
	PlaceFoldersOf,
	placeAccess,
	reachablePath,
} from "@earendil-works/pi-roam/v1/server/files";
import { type Checked, Planning, type ProjectRead } from "./contract.ts";
import { Feed } from "./feed.ts";
import { type Followed, followProject } from "./follow-project.ts";
import { followed } from "./followed.ts";
import { messages } from "./messages.ts";
import { nameOf } from "./paths.ts";
import { filesIn, hasCommands, onNetwork } from "./reader.ts";
import { openspec } from "./run.ts";

/** The most text shown of one file. */
const TEXT_MAX = 1024 * 1024;

/** Serves `Planning` on `host`. */
export function servePlanning(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Planning,
		({ workspace, machine, folder }, _principal, { access, kind }, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			// Use reads all of it, so every such reader of the folder shares one follower; Read has one of its own.
			const feed = access === "use" ? self.get(Feed, { machine, kind, folder }) : undefined;
			const place = access === "read" ? self.get(PlaceFoldersOf, { workspace, machine }) : undefined;
			let current: Followed | undefined;
			const reached = async (ctx: Context) => {
				const at = await reachMachine(things, keep.value, workspace, machine, ctx);
				if (at === undefined)
					throw invalid("args", "openspec: the machine can't be reached", {
						message: messages.message("unreachable"),
					});
				return at;
			};
			/** The machine, and `path` on it with its links followed, for a caller who may read it. */
			const open = async (path: string, ctx: Ctx) => {
				const at = await reached(ctx);
				const reach =
					place === undefined ? USE : ({ kind: "read", folders: await foldersNow(place, ctx) } as const);
				const real = await reachablePath(at, reach, workspace, path, ctx);
				return { env: at.env, path: real };
			};
			/** As `open`, for a path in an `openspec` folder. */
			const inOpenSpec = async (path: string, ctx: Ctx) => {
				const opened = await open(path, ctx);
				if (!opened.path.includes("/openspec/")) throw forbidden(`openspec: ${path} is in no openspec folder`);
				return opened;
			};
			return {
				read:
					feed !== undefined
						? self.derive([feed.read], ([read]) => read)
						: self.follow(
								followed<ProjectRead>(
									() => runtime.value.host,
									folder,
									async (root, tell) => {
										const folders = await place!.folders.watch(root);
										const following = await followProject(
											{ reach: reached, folder, allowed: (path) => inFolders(folders.value, path), tell },
											root,
										);
										folders.start(() => following.refresh());
										current = following;
										return async () => {
											current = undefined;
											await folders.stop();
											await following.stop();
										};
									},
								),
							),
				refresh: async (ctx) => {
					if (feed !== undefined) return feed.refresh(ctx);
					await current?.refresh();
					return null;
				},
				files: async ({ path }, ctx) => {
					const at = await inOpenSpec(path, ctx);
					return filesIn(at.env, at.path, ctx);
				},
				text: async ({ path }, ctx) => {
					const at = await inOpenSpec(path, ctx);
					const info = await at.env.fileInfo(at.path, ctx);
					if (!info.ok) throw invalid("args", `openspec: ${path}: ${info.error.message}`);
					if (info.value.kind !== "file" || info.value.size > TEXT_MAX) return OTHER;
					const text = await at.env.readTextFile(at.path, ctx);
					if (!text.ok || text.value.includes("\0") || text.value.includes("\uFFFD")) return OTHER;
					return { kind: "text", text: text.value };
				},
				check: async ({ path }, ctx) => {
					const at = await inOpenSpec(path, ctx);
					if (await onNetwork(at.env, at.path, ctx))
						throw invalid("args", "openspec: the check is too slow on a network drive", {
							message: messages.message("checkNetwork"),
						});
					return checked(at.env, at.path, ctx);
				},
				commands: async ({ folder: asked }, ctx) => {
					const at = await open(asked, ctx);
					return hasCommands(at.env, at.path, ctx);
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
						: // The access read an answer on the machine, so there is one.
							allow({ access: access.kind, kind: given[params.machine]!.kind }),
				);
			},
		},
	);
}

const USE = { kind: "use" } as const;
const OTHER = { kind: "other" } as const;
const NOT_A_PERSON = deny("openspec: for people; agents use the openspec command");

/** OpenSpec's own check of the change in `path`. */
async function checked(env: Parameters<typeof openspec>[0], path: string, ctx: Context): Promise<Checked> {
	const root = path.split("/openspec/changes/")[0]!;
	const name = nameOf(path);
	if (root === path || !/^[A-Za-z0-9][\w.-]*$/.test(name)) throw invalid("args", `openspec: ${path} is no change`);
	const args = ["validate", name, "--type", "change", "--json", "--no-interactive"];
	const answer = await openspec(env, args, root, ctx);
	if (answer.kind === "noCli")
		throw invalid("args", "openspec: not installed on this machine", { message: messages.message("noCli") });
	const { items, status } = answer.value as {
		items?: { valid?: boolean; issues?: { level?: string; message?: string }[] }[];
		status?: { message?: string }[];
	};
	const [item] = items ?? [];
	if (item === undefined) throw invalid("args", `openspec: ${status?.[0]?.message ?? "no answer"}`);
	return {
		valid: item.valid === true,
		issues: (item.issues ?? []).map(({ level, message }) => ({ level: level ?? "", message: message ?? "" })),
	};
}
