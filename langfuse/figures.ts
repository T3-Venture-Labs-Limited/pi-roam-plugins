// What is counted in a run, without any model: tokens, cost, times, and the facts that something went wrong.

import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-roam/v1/worker";
import { answerOf, type Run, type Step, wordsOf } from "./runs.ts";

/** When a reply's first piece and its first visible words arrived, by the reply's start (`message.timestamp`), epoch ms. */
export type Arrivals = ReadonlyMap<number, { readonly first?: number; readonly words?: number }>;

/** One model's part of a run. */
export type ModelPart = {
	readonly model: string;
	readonly replies: number;
	readonly cost: number;
	/** New input, what came from the cache, what was put in it, and what was written. */
	readonly input: number;
	readonly cached: number;
	readonly kept: number;
	readonly output: number;
	/** The tokens and the time a speed is told by; 0: none was measured. */
	readonly timedTokens: number;
	readonly timedMs: number;
	/** The waits for the first piece of each reply, ms. */
	readonly firstMs: readonly number[];
};

export type Figures = {
	readonly models: readonly ModelPart[];
	readonly cost: number;
	/** From the message to the first words he could read; `null`: not measured. */
	readonly waitMs: number | null;
	readonly calls: number;
	/** Failed calls by tool. */
	readonly errors: Readonly<Record<string, number>>;
	/** The tool of the first three failed calls in a row; `""`: none. */
	readonly stuck: string;
	/** Files were changed and nothing was run after the last change. */
	readonly unchecked: boolean;
	/** The answer says the work is done (his rule: a last line `Status: done`). */
	readonly saysDone: boolean;
	/** Messages sent while it worked. */
	readonly during: number;
};

/** A reply shorter than this says nothing about speed. */
const SPEED_MIN = 50;
const IN_A_ROW = 3;

export const modelOf = (message: AssistantMessage): string => message.model.replace(/^~?[^/]+\//, "");

/** Whether the model thought without showing any of it: its tokens then came before its first visible piece. */
const hidden = (message: AssistantMessage): boolean =>
	(message.usage.reasoning ?? 0) > 0 &&
	!message.content.some((part) => part.type === "thinking" && part.thinking.trim() !== "");

export function figuresOf(run: Run, arrivals: Arrivals = new Map()): Figures {
	const models = new Map<string, { -readonly [K in keyof ModelPart]: ModelPart[K] } & { firstMs: number[] }>();
	let cost = 0;
	let waitMs: number | null | undefined;
	const errors: Record<string, number> = {};
	let calls = 0;
	let failing = 0;
	let stuck = "";
	for (const step of run.steps) {
		if (step.kind === "reply") {
			const { message } = step;
			const { usage } = message;
			const model = modelOf(message);
			const part = models.get(model) ?? {
				model,
				replies: 0,
				cost: 0,
				input: 0,
				cached: 0,
				kept: 0,
				output: 0,
				timedTokens: 0,
				timedMs: 0,
				firstMs: [],
			};
			models.set(model, part);
			part.replies += 1;
			part.cost += usage.cost.total;
			part.input += usage.input;
			part.cached += usage.cacheRead;
			part.kept += usage.cacheWrite;
			part.output += usage.output;
			cost += usage.cost.total;
			const arrived = arrivals.get(message.timestamp);
			if (arrived?.first !== undefined) {
				const first = Math.max(0, arrived.first - message.timestamp);
				part.firstMs.push(first);
				const writing = (message.durationMs ?? 0) - first;
				if (usage.output >= SPEED_MIN && writing > 0 && !hidden(message)) {
					part.timedTokens += usage.output;
					part.timedMs += writing;
				}
			}
			// The first reply with words decides: when its wait wasn't measured, the run has none.
			if (waitMs === undefined && wordsOf(message) !== "")
				waitMs = arrived?.words === undefined ? null : Math.max(0, arrived.words - run.start.at);
		} else if (step.kind === "result") {
			calls += 1;
			const { message } = step;
			if (message.isError && !step.stopped) {
				errors[message.toolName] = (errors[message.toolName] ?? 0) + 1;
				failing += 1;
				if (failing === IN_A_ROW && stuck === "") stuck = message.toolName;
			} else failing = 0;
		}
	}
	const answer = answerOf(run)?.text ?? "";
	return {
		models: [...models.values()],
		cost,
		waitMs: waitMs ?? null,
		calls,
		errors,
		stuck,
		unchecked: run.ending === "answered" && isUnchecked(run.steps),
		saysDone: /^\W*status\W+done\b/i.test(answer.trimEnd().split("\n").at(-1) ?? ""),
		during: run.steps.filter(({ kind }) => kind === "said").length,
	};
}

/** A command that writes a file, and one that looks at what came of it. */
const WRITES = /(?:^|[\n;&|]\s*)(?:sed\s+-i|tee\s|cat\s*>|cat\s*<<[^\n]*>|git\s+apply|patch\s)/;
const LOOKS =
	/\b(?:test|tests|check|lint|build|tsc|curl|node|python3?|pytest|cargo|go|npm|npx|openspec|screenshot|diff|status|validate)\b/;
/** Notes and texts need no command to be right. */
const TEXTS = /\.(?:md|mdx|txt|csv)$/i;

const NAMES_TEXT = /\.(?:md|mdx|txt|csv)\b/i;
const NAMES_CODE = /\.(?:[cm]?[jt]sx?|py|sh|json|ya?ml|toml|css|html?|qml|cpp|h|rs|go|sql|lua|conf)\b/i;
/** Whether `command` changes files that need a check: not when it names notes and no code. */
const writesCode = (command: string): boolean =>
	WRITES.test(command) && !LOOKS.test(command) && (NAMES_CODE.test(command) || !NAMES_TEXT.test(command));

const commandOf = (input: unknown): string => {
	const command = (input as { command?: unknown } | undefined)?.command;
	return typeof command === "string" ? command : "";
};
const pathOf = (input: unknown): string => {
	const path = (input as { path?: unknown } | undefined)?.path;
	return typeof path === "string" ? path : "";
};

/** Whether files were changed and nothing was run after the last change. */
function isUnchecked(steps: readonly Step[]): boolean {
	const asked = new Map<string, unknown>();
	let changed = false;
	const did = (name: string, input: unknown) => {
		if (name === "write" || name === "edit") {
			if (!TEXTS.test(pathOf(input))) changed = true;
		} else if (name === "bash") {
			const command = commandOf(input);
			// A command on notes neither changes code nor checks it.
			if (WRITES.test(command) && !writesCode(command) && !LOOKS.test(command)) return;
			changed = writesCode(command);
		} else if (name !== "read" && name !== "codemode") changed = false;
	};
	for (const step of steps) {
		if (step.kind === "reply") {
			for (const part of step.message.content) if (part.type === "toolCall") asked.set(part.id, part.arguments);
		} else if (step.kind === "result" && !step.message.isError) {
			did(step.message.toolName, asked.get(step.message.toolCallId));
			for (const nested of nestedOf(step.message)) if (nested.status === "ok") did(nested.name, nested.arguments);
		}
	}
	return changed;
}

export const nestedOf = (message: ToolResultMessage) => message.nestedCalls?.calls ?? [];
