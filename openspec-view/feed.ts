// A folder's OpenSpec followed once for everyone who may read all of the machine it is on: the view beside a chat, its
// progress button, each pinned change and the app of every page hold this one object, so a project has one set of
// watchers and one read per change, however many look. Followed only while somebody does, and a little longer, so a view
// closed and opened again is there at once. Server only; it checks no caller.

import { type FacetHost, invalid, KindName, method, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { ProjectRead } from "./contract.ts";
import { type Followed, followProject } from "./follow-project.ts";
import { followed } from "./followed.ts";
import { messages } from "./messages.ts";
import { openspecPlugin } from "./plugin.ts";

/** How long a folder stays followed after its last reader. */
const LINGER_MS = 30_000;

/** The OpenSpec of folder `folder` on a machine of kind `kind` (see the file's head). */
export const Feed = openspecPlugin.local("feed", {
	version: 1,
	params: { machine: MachineId, kind: KindName, folder: str() },
	members: {
		read: ProjectRead,
		/** Reads all of it again. */
		refresh: method(),
	},
});

/** Serves `Feed` on `host`. */
export function serveFeed(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Feed,
		({ machine, kind, folder }, self) => {
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			let current: Followed | undefined;
			return {
				read: self.follow(
					followed<ProjectRead>(
						() => runtime.value.host,
						folder,
						async (root, tell) => {
							const following = await followProject(
								{
									reach: async (context) => {
										const at = await keep.value.reach(machine, kind, context);
										if (at === undefined)
											throw invalid("args", "openspec: the machine can't be reached", {
												message: messages.message("unreachable"),
											});
										return at;
									},
									folder,
									allowed: () => true,
									tell,
								},
								root,
							);
							current = following;
							return async () => {
								current = undefined;
								await following.stop();
							};
						},
					),
				),
				refresh: async () => {
					await current?.refresh();
					return null;
				},
			};
		},
		{ linger: LINGER_MS },
	);
}
