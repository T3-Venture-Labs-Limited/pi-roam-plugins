// What the buttons put in a session's message box: the `/opsx-…` command where those are installed in the folder the
// session works in, else the same request in words.

import type { Change } from "./contract.ts";

/** What a button asks the agent for. */
export type Action = "implement" | "update" | "explore" | "archive";

const COMMANDS: Readonly<Record<Action, string>> = {
	implement: "opsx-apply",
	update: "opsx-update",
	explore: "opsx-explore",
	archive: "opsx-archive",
};

/** Where a session asks from: the root its folder leads to, the store that is, and whether it has the commands. */
export type From = { readonly root: string; readonly store: string; readonly commands: boolean };

/** The request for `action` on `change`. The change's folder is named where the session's own root doesn't hold it. */
export function requestFor(action: Action, change: Pick<Change, "name" | "root">, from: From): string {
	const { name, root } = change;
	const elsewhere = root === from.root ? "" : ` (this change is in the worktree ${root}: work there)`;
	if (from.commands) return `/${COMMANDS[action]} ${name}${elsewhere} `;
	const at = from.store === "" ? "" : ` in the OpenSpec store "${from.store}"`;
	const what = `the OpenSpec change "${name}"${at}${elsewhere}`;
	switch (action) {
		case "implement":
			return `Implement ${what}. Start with \`openspec instructions apply --change "${name}" --json\` and follow what it says. `;
		case "update":
			return `Update the plan of ${what}: read its files (\`openspec status --change "${name}" --json\` lists them), then change this: `;
		case "explore":
			return `Let's think through ${what}. Read its files first and change nothing. My question: `;
		case "archive":
			return `Archive ${what}. Start with \`openspec instructions archive --change "${name}" --json\` and follow what it says. `;
	}
}

/** The request for a new change, for the person to finish. */
export function requestForNew(commands: boolean): string {
	return commands
		? "/opsx-propose "
		: "Propose a new OpenSpec change: make it with `openspec new change`, then write each file `openspec status` lists, following `openspec instructions`. What I want: ";
}

/** Whether `text` is a command as `requestFor` or `requestForNew` writes it, with nothing typed after it. */
export function isRequest(text: string): boolean {
	return /^\/opsx-(propose|(apply|update|explore|archive) \S+( \(this change is in the worktree [^)]*: work there\))?)$/.test(
		text.trim(),
	);
}

/** Why an open change needs a person: finished and not archived, or files not written or empty. */
export type Attention =
	| { readonly kind: "finished" }
	| { readonly kind: "missing" | "empty"; readonly files: readonly string[] };

/** What about `change` needs a person, if anything. */
export function attentionOf({
	artifacts,
	done,
	total,
}: Pick<Change, "artifacts" | "done" | "total">): Attention | undefined {
	const missing = artifacts.filter(({ state }) => state === "ready" || state === "blocked").map(({ id }) => id);
	if (missing.length > 0) return { kind: "missing", files: missing };
	const empty = artifacts.filter(({ state }) => state === "empty").map(({ id }) => id);
	if (empty.length > 0) return { kind: "empty", files: empty };
	return total > 0 && done === total ? { kind: "finished" } : undefined;
}
