// A chat's entries as runs. A run goes from the message that starts the agent to the end of its work: a message sent
// while it works belongs to it. Pure: entries in, runs out.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { AssistantMessage, EntryRecord, ToolResultMessage } from "@earendil-works/pi-roam/v1/worker";

/** Who started a run. `helper`: a subagent's report; `agent`: another agent's message; `plugin`: an automation's and such. */
export type StarterKind = "person" | "helper" | "agent" | "plugin" | "unknown";

/** A message to the agent. */
export type Said = {
	readonly by: StarterKind;
	/** A person's id, a plugin's name, or a conversation's. */
	readonly who: string;
	readonly text: string;
	readonly at: number;
	readonly entry: number;
};

/** A step of a run, in order. */
export type Step =
	| { readonly kind: "reply"; readonly message: AssistantMessage; readonly entry: number }
	| { readonly kind: "result"; readonly message: ToolResultMessage; readonly entry: number; readonly stopped: boolean }
	| { readonly kind: "said"; readonly said: Said }
	| { readonly kind: "note"; readonly name: string; readonly at: number; readonly entry: number };

/** How a run ended. `open`: it still works. */
export type Ending = "answered" | "failed" | "stopped" | "open";

export type Run = {
	readonly start: Said;
	readonly steps: readonly Step[];
	readonly ending: Ending;
	/** Its last entry. */
	readonly last: number;
	readonly endedAt: number;
};

function textOf(content: unknown): string {
	if (typeof content === "string") return content.trim();
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part: { type?: unknown; text?: unknown; mimeType?: unknown }) =>
			part.type === "text" && typeof part.text === "string"
				? [part.text.trim()]
				: part.type === "image"
					? [`[picture ${typeof part.mimeType === "string" ? part.mimeType : ""}]`]
					: [],
		)
		.filter((text) => text !== "")
		.join("\n\n");
}

/** What a reply says, without its thoughts and calls. */
export const wordsOf = (message: AssistantMessage): string => textOf(message.content);
/** A tool's result as text; a picture by its kind only. */
export const resultOf = (message: ToolResultMessage): string => textOf(message.content);

/** The message in `entry`, when it is one that sets the agent to work. */
export function saidIn(entry: EntryRecord): Said | undefined {
	const message = entry.model?.[0];
	const author = inputAuthor(entry);
	if (message?.role !== "user" || author === undefined) return undefined;
	const text = textOf(typeof message.content === "string" ? message.content : saidParts(message.content, entry));
	return { ...starterOf(author), text, at: message.timestamp, entry: entry.id };
}

function starterOf(author: NonNullable<ReturnType<typeof inputAuthor>>): Pick<Said, "by" | "who"> {
	switch (author.kind) {
		case "person":
			return { by: "person", who: author.person };
		case "subagent":
			return { by: "helper", who: author.conversation };
		case "conversation":
			return { by: "agent", who: author.conversation };
		case "agent":
			return { by: "agent", who: author.session };
		case "plugin":
			return { by: "plugin", who: author.plugin };
		default:
			return { by: "unknown", who: "" };
	}
}

const isStopped = (entry: EntryRecord): boolean => {
	const data = entry.data as { readonly diagnostics?: readonly { readonly code?: unknown }[] } | undefined;
	return data?.diagnostics?.some(({ code }) => code === "aborted" || code === "abandoned") === true;
};

/** How the work ended with its last step, as far as that says: a reply without calls ends it. */
function endedBy(step: Step | undefined): Ending | undefined {
	if (step?.kind === "result") return step.stopped ? "stopped" : undefined;
	if (step?.kind !== "reply") return undefined;
	switch (step.message.stopReason) {
		case "stop":
		case "length":
			return "answered";
		case "aborted":
			return "stopped";
		case "error":
			return "failed";
		default:
			return undefined;
	}
}

/**
 * The runs in `entries` (one conversation's, in order, from the start of a run). `idle`: the agent does nothing now, so
 * the last run is over too. Entries before the first message are nobody's.
 */
export function runsOf(entries: readonly EntryRecord[], idle: boolean): Run[] {
	const runs: Run[] = [];
	let start: Said | undefined;
	let steps: Step[] = [];
	let last = 0;
	const close = (over: boolean) => {
		if (start === undefined) return;
		const work = steps.findLast((step) => step.kind === "reply" || step.kind === "result");
		const by = endedBy(work);
		// Over without a word of its own: cut off by a stop, a crash or a reset.
		const ending = by ?? (over ? "stopped" : "open");
		const ends = steps.map((step) =>
			step.kind === "reply"
				? step.message.timestamp + (step.message.durationMs ?? 0)
				: step.kind === "result"
					? step.message.timestamp
					: 0,
		);
		runs.push({ start, steps, ending: over ? ending : "open", last, endedAt: Math.max(start.at, ...ends) });
	};
	for (const entry of entries) {
		const said = saidIn(entry);
		const message = entry.model?.[0];
		if (said !== undefined) {
			const work = steps.findLast((step) => step.kind === "reply" || step.kind === "result");
			if (start === undefined || endedBy(work) !== undefined) {
				close(true);
				start = said;
				steps = [];
			} else steps.push({ kind: "said", said });
		} else if (start === undefined) continue;
		else if (message?.role === "assistant") steps.push({ kind: "reply", message, entry: entry.id });
		else if (message?.role === "toolResult")
			steps.push({
				kind: "result",
				message: message as ToolResultMessage,
				entry: entry.id,
				stopped: isStopped(entry),
			});
		else if (entry.kind === "pi.compaction")
			steps.push({ kind: "note", name: "chat shortened", at: message?.timestamp ?? last, entry: entry.id });
		last = entry.id;
	}
	close(idle);
	return runs;
}

/** The run's final answer: the words of its last reply, when that ended it. */
export function answerOf(run: Run): { readonly text: string; readonly at: number } | undefined {
	const reply = run.steps.findLast((step) => step.kind === "reply");
	if (reply === undefined || run.ending !== "answered") return undefined;
	const text = wordsOf(reply.message);
	return text === "" ? undefined : { text, at: reply.message.timestamp };
}
