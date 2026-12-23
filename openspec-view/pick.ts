// Which copy of a change counts. A project's worktrees each hold a copy of its OpenSpec folder, most of them out of
// date, so each change is shown once: archived when any checkout archived it, else the copy with the most ticked tasks.
// The change a worktree is for is shown from there to a session working in that worktree.

/** A copy of an open change in one checkout. */
export type Copy = {
	readonly name: string;
	readonly root: string;
	readonly worktree: string;
	readonly branch: string;
	readonly done: number;
	readonly total: number;
};

/** An archived change in one checkout: its folder's name, its name without the day. */
export type ArchivedCopy = { readonly id: string; readonly name: string; readonly date: string; readonly root: string };

/** An archive folder's name taken apart: `2026-12-21-add-login`. */
export function archivedName(id: string): { readonly name: string; readonly date: string } {
	const match = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(id);
	return match === null ? { name: id, date: "" } : { name: match[2]!, date: match[1]! };
}

/**
 * The copy to show of each open change of `copies`, `archived` ones left out (unless the same checkout has it open too:
 * a name used again). `linked`: the asked root, where it is a worktree's: its copy of its own change is the one shown.
 */
export function pickOpen<T extends Copy>(
	copies: readonly T[],
	archived: readonly ArchivedCopy[],
	linked: string | undefined,
): T[] {
	const gone = new Map<string, Set<string>>();
	for (const { name, root } of archived) gone.set(name, (gone.get(name) ?? new Set()).add(root));
	const byName = new Map<string, T[]>();
	for (const copy of copies) byName.set(copy.name, [...(byName.get(copy.name) ?? []), copy]);
	return [...byName].flatMap(([name, all]) => {
		const roots = gone.get(name);
		const open = roots === undefined ? all : all.filter((copy) => roots.has(copy.root));
		const own = (copy: T) => Number(isFor(copy.worktree, copy.branch, name));
		const [best] = open.sort(
			(a, b) =>
				Number(b.root === linked) * own(b) - Number(a.root === linked) * own(a) ||
				b.done - a.done ||
				own(b) - own(a) ||
				Number(b.worktree === "") - Number(a.worktree === ""),
		);
		return best === undefined ? [] : [best];
	});
}

/** The archived changes of `archived`, each name from one checkout (the first that has it), newest first. */
export function pickArchived(archived: readonly ArchivedCopy[]): ArchivedCopy[] {
	const from = new Map<string, string>();
	for (const { name, root } of archived) if (!from.has(name)) from.set(name, root);
	return archived
		.filter(({ name, root }) => from.get(name) === root)
		.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

/**
 * Whether a worktree is the one for change `name`: its folder or its branch (`anna/dev-42-filters`) named as the
 * change is, up to the issue's number where the change's name starts with one (`dev-42`).
 */
export function isFor(worktree: string, branch: string, name: string): boolean {
	if (worktree === "") return false;
	const id = /^[a-z]+-\d+(?=-|$)/.exec(name)?.[0] ?? name;
	return [worktree, branch.split("/").at(-1) ?? ""].some((text) => text === id || text.startsWith(`${id}-`));
}
