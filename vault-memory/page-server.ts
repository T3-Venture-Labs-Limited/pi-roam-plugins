// The Memory page on the server: the thing its view belongs to, and the owner's object, the only way from a page to the notes.

import { basename } from "node:path";
import { constant, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { VaultHost } from "./agent-server.ts";
import { MemoryPage, Pages } from "./contract.ts";
import { DeskHost } from "./desk-server.ts";
import { vaultDir } from "./env.ts";
import { OwnMemory } from "./own.ts";
import { shownAs } from "./picking.ts";

/** Serves the page on `host`. */
export function serveMemoryPage(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, MemoryPage, { implement: () => ({ ready: () => constant<boolean>(true) }) });
	serveSelections(host, [Pages]);
	host.serve(
		OwnMemory,
		(_params, _principal, _admitted, self) => {
			const desk = self.get(DeskHost, {});
			const vault = self.get(VaultHost, {});
			return {
				notes: desk.notes,
				questions: desk.questions,
				changes: desk.changes,
				waiting: self.derive([desk.questions], ([all]) => all.length),
				problem: desk.problem,
				vault: constant(basename(vaultDir())),
				change: (args, ctx) => desk.change({ ...args, by: "page" }, ctx),
				confirm: (args, ctx) => desk.confirm({ ...args, by: "page" }, ctx),
				forget: (args, ctx) => desk.forget({ ...args, by: "page" }, ctx),
				add: (args, ctx) => desk.add({ ...args, by: "page" }, ctx),
				settle: (args, ctx) => desk.settle(args, ctx),
				undo: (args, ctx) => desk.undo(args, ctx),
				tryOut: async ({ text, note }, ctx) => {
					const { lines, why } = await vault.would({ text, title: note }, ctx);
					const found = lines.flatMap((shown) => {
						for (const { file, title, lines: own } of desk.notes.value)
							for (const line of own)
								if (shownAs(line.text, { title }) === shown)
									return [{ file, head: line.head, text: line.text }];
						return [];
					});
					return { lines: found, why };
				},
			};
		},
		{ admit: admitOwner },
	);
}
