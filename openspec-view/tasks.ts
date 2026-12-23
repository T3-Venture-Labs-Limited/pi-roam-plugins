// A change's tasks as `tasks.md` writes them: counted exactly as the `openspec` command counts them (its own rule,
// `utils/task-progress.js`: any list marker, any one-character box, only `x` is done), and in groups by heading.

/** OpenSpec's own rule for a task line. */
const TASK = /^\s*(?:[-*+]|\d{1,9}[.)])\s*\[(?:\s*([^\]\s]?)\s*\](?![([])|\s+\])\s*(.*)/;

/** Whether `line` is a task, and done. */
function taskOf(line: string): { readonly done: boolean } | undefined {
	const match = TASK.exec(line);
	return match === null ? undefined : { done: (match[1] ?? "").toLowerCase() === "x" };
}

/** How many tasks `text` has, and how many are done. */
export function countTasks(text: string): { readonly done: number; readonly total: number } {
	let done = 0;
	let total = 0;
	for (const line of text.split("\n")) {
		const task = taskOf(line);
		if (task === undefined) continue;
		total++;
		if (task.done) done++;
	}
	return { done, total };
}

/** One group of tasks: its heading (`""`: what comes before the first), its text, its counts. */
export type TaskGroup = {
	readonly title: string;
	readonly text: string;
	readonly done: number;
	readonly total: number;
};

/** `text`'s groups, a new one at each `##` heading; `open`: without the finished tasks and what is written under them. */
export function groupsOf(text: string, open: boolean): TaskGroup[] {
	const groups: { title: string; lines: string[] }[] = [{ title: "", lines: [] }];
	for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
		const heading = /^##\s+(.*)$/.exec(line);
		if (heading === null) groups.at(-1)!.lines.push(line);
		else groups.push({ title: heading[1]!.trim(), lines: [] });
	}
	return groups
		.map(({ title, lines }) => ({
			title,
			text: (open ? withoutDone(lines) : lines).join("\n").trim(),
			...countTasks(lines.join("\n")),
		}))
		.filter((group) => group.title !== "" || group.text !== "");
}

/** `lines` without the finished tasks and the lines under each (indented deeper, or running on from it). */
function withoutDone(lines: readonly string[]): string[] {
	const kept: string[] = [];
	// The indent of the finished task being dropped; none: nothing is.
	let dropping: number | undefined;
	for (const line of lines) {
		const indent = line.length - line.trimStart().length;
		const task = taskOf(line);
		if (task !== undefined) {
			// An open task under a finished one stays: it is still to do.
			if (task.done) {
				dropping = indent;
				continue;
			}
			dropping = undefined;
		} else if (line.trim() === "" || /^#/.test(line)) dropping = undefined;
		else if (dropping !== undefined) continue;
		kept.push(line);
	}
	return kept;
}

/** A part of a group's text, and what tells it from the others while the text around it changes. */
export type TaskBlock = { readonly key: string; readonly text: string };

/**
 * Group text `text` cut at each outermost task and each heading, so each is drawn on its own: a task added, taken out
 * or moved then leaves every other as it is. A block's key is its first two lines without their boxes, so it stays
 * the same block when it is ticked or a note is added at its end; blocks that start the same are told apart by their order.
 * Comments are left out first, as one may hold tasks; a link's address given elsewhere in the text comes with its block.
 */
export function blocksOf(text: string): TaskBlock[] {
	const blocks: string[][] = [[]];
	let outermost: number | undefined;
	let fence: string | undefined;
	const addresses: (readonly [label: string, line: string])[] = [];
	for (const line of withoutComments(text).split("\n")) {
		const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (mark !== undefined) {
			if (fence === undefined) fence = mark;
			else if (mark.startsWith(fence)) fence = undefined;
		} else if (fence === undefined) {
			const address = /^ {0,3}(\[[^\]]+\]):\s*(?:<[^>]*>|\S+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/.exec(
				line,
			)?.[1];
			if (address !== undefined) {
				addresses.push([address.toLowerCase(), line.trim()]);
				continue;
			}
			const task = taskOf(line) !== undefined;
			const indent = line.length - line.trimStart().length;
			if (task) outermost ??= indent;
			if ((task && indent <= outermost!) || /^#{1,6}\s/.test(line)) blocks.push([]);
		}
		blocks.at(-1)!.push(line);
	}
	const seen = new Map<string, number>();
	return blocks.flatMap((lines) => {
		const block = lines.join("\n").replace(/^\n+/, "").trimEnd();
		if (block.trim() === "") return [];
		const starts = block
			.split("\n", 2)
			.join("\n")
			.replace(/\[[^\]]?\]/g, "[]")
			.trim();
		const nth = seen.get(starts) ?? 0;
		seen.set(starts, nth + 1);
		const low = block.toLowerCase();
		const linked = addresses.filter(([label]) => low.includes(label)).map(([, line]) => line);
		return [{ key: `${nth} ${starts}`, text: [block, ...(linked.length === 0 ? [] : ["", ...linked])].join("\n") }];
	});
}

/** Markdown `text` without its comments, notes to the writer. */
export function withoutComments(text: string): string {
	return text.replace(/<!--[\s\S]*?-->/g, "");
}
