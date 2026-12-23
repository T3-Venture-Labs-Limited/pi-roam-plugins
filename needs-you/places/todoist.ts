// A Todoist task for mail that needs doing and no reply, through composio, by the rules of his reply queue. Each task
// names the mail's id; an open task naming it already means none is added. Todoist's search may only see titles, and
// the id is in the description, so the tasks with the label these all carry are looked through as well.

import { TODOIST } from "../profile.ts";
import { callComposio } from "./composio.ts";
import { PlaceError } from "./types.ts";

const { account: ACCOUNT, inbox: INBOX, label: LABEL } = TODOIST;

/** A task to add. */
export type NewTask = {
	/** A short imperative without a date. */
	readonly title: string;
	/** Todoist's: 4 is the most urgent. */
	readonly priority: 1 | 2 | 3 | 4;
	/** From, subject, link and the one action. */
	readonly description: string;
	/** The mail's message id, which no other task names. */
	readonly mark: string;
	/** The conversation's id, which an earlier mail's task has in its link: a reminder makes no second task. */
	readonly thread: string;
};

export type Added = { readonly kind: "added"; readonly id: string } | { readonly kind: "exists" };

/** The marks being added now: a second press waits for the first and then finds its task. */
const adding = new Map<string, Promise<Added>>();

const changed = (): PlaceError => new PlaceError("failed", "Todoist answered in a form this plugin doesn't know");

/** Whether an open task that `query` finds passes `is`, looking through at most `pages` pages. */
async function open(
	query: string,
	pages: number,
	is: (task: unknown) => boolean,
	signal: AbortSignal,
): Promise<boolean> {
	let cursor = "";
	// A filtered page can be empty while a later one isn't.
	for (let page = 0; page < pages; page++) {
		const args = { query, limit: 200, ...(cursor === "" ? {} : { cursor }) };
		const data = await callComposio("TODOIST_FILTER_TASKS", ACCOUNT, args, signal);
		if (!Array.isArray(data.results)) throw changed();
		if (data.results.some(is)) return true;
		cursor = typeof data.next_cursor === "string" ? data.next_cursor : "";
		if (cursor === "") break;
	}
	return false;
}

/** Whether a task's description names the mail. */
function names(task: unknown, mark: string): boolean {
	const description =
		typeof task === "object" && task !== null && "description" in task ? task.description : undefined;
	if (typeof description !== "string") throw changed();
	return description.includes(mark);
}

async function add(task: NewTask, signal: AbortSignal): Promise<Added> {
	const { title, priority, description, mark, thread } = task;
	if (await open(`search: ${mark}`, 5, () => true, signal)) return { kind: "exists" };
	if (await open(`@${LABEL}`, 10, (one) => names(one, mark) || (thread !== "" && names(one, thread)), signal))
		return { kind: "exists" };
	const data = await callComposio(
		"TODOIST_CREATE_TASK",
		ACCOUNT,
		{
			content: title,
			description: `${description.trimEnd()}\n\n${mark}`,
			project_id: INBOX,
			labels: [LABEL],
			due_string: "today",
			priority,
		},
		signal,
	);
	return { kind: "added", id: typeof data.id === "string" ? data.id : "" };
}

/** Adds the task unless an open one names the same mail. */
export async function addTask(task: NewTask, signal: AbortSignal): Promise<Added> {
	// The mark goes into a Todoist filter, so it may hold none of the filter's signs.
	if (!/^[A-Za-z0-9._:@=-]+$/.test(task.mark)) throw new PlaceError("failed", "Not a mail's id");
	if (task.title.trim() === "") throw new PlaceError("failed", "A task needs a title");
	if (![1, 2, 3, 4].includes(task.priority)) throw new PlaceError("failed", "Priority is 1 to 4");
	const before = adding.get(task.mark) ?? Promise.resolve(undefined);
	const mine = before.catch(() => undefined).then(() => add(task, signal));
	adding.set(task.mark, mine);
	try {
		return await mine;
	} finally {
		if (adding.get(task.mark) === mine) adding.delete(task.mark);
	}
}
