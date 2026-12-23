// Which project's note belongs to a folder. Links count as the folder they lead to, and the closest folder wins.

import { join, resolve, sep } from "node:path";
import type { Note } from "./notes.ts";

/** A folder as a note writes it (`~/projects/bakery`), as a full path. */
export const fullPath = (folder: string, home: string): string =>
	folder === "~" ? home : folder.startsWith("~/") ? join(home, folder.slice(2)) : resolve(home, folder);

/** Where paths lead, in their order; itself for one that isn't there. */
export type Lead = (paths: readonly string[]) => Promise<readonly string[]>;

/** Whether `path` is `folder` or inside it. */
export const within = (path: string, folder: string): boolean =>
	path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** The project's note for the first of `paths` that one names; `undefined`: none does. */
export async function noteFor(
	paths: readonly string[],
	notes: readonly Note[],
	home: string,
	lead: Lead,
): Promise<Note | undefined> {
	const written = notes.flatMap((note) =>
		note.kind === "project" ? note.folders.map((folder) => ({ folder: fullPath(folder, home), note })) : [],
	);
	const led = await lead([...paths, ...written.map(({ folder }) => folder)]);
	const named = written.map(({ note }, index) => ({ folder: led[paths.length + index]!, note }));
	for (const at of led.slice(0, paths.length)) {
		const [best] = named
			.filter(({ folder }) => within(at, folder))
			.sort((one, other) => other.folder.length - one.folder.length);
		if (best !== undefined) return best.note;
	}
	return undefined;
}
