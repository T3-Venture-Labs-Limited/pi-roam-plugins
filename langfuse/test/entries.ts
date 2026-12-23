// Made-up entries of a chat, as Pi Roam stores them.

import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";

export type Chat = { readonly entries: EntryRecord[]; at: number };

export const chat = (): Chat => ({ entries: [], at: Date.UTC(2026, 11, 14, 9) });

function add(c: Chat, kind: string, model: unknown, data?: unknown, seconds = 1): EntryRecord {
	const entry = {
		kind,
		id: c.entries.length + 1,
		conversationId: 1,
		...(model === undefined ? {} : { model: [{ timestamp: c.at, ...(model as object) }] }),
		...(data === undefined ? {} : { data }),
	} as unknown as EntryRecord;
	c.entries.push(entry);
	c.at += seconds * 1000;
	return entry;
}

type Author = { readonly kind: string; readonly [name: string]: unknown };
const SAM: Author = { kind: "person", person: "sam", name: "Sam" };

export const says = (c: Chat, text: string, author: Author = SAM) =>
	add(
		c,
		"pi.harness.input",
		{
			role: "user",
			content: [
				{ type: "text", text: `<sender kind="${author.kind}" name="Sam"/>` },
				{ type: "text", text },
			],
		},
		{ author },
	);

export type Call = { readonly id: string; readonly name?: string; readonly arguments?: unknown };

export function replies(
	c: Chat,
	text: string,
	{
		calls = [],
		stop,
		cost = 0.01,
		output = 100,
		reasoning,
		thinking = "",
		model = "claude-opus-5-6",
		seconds = 5,
	}: {
		readonly calls?: readonly Call[];
		readonly stop?: string;
		readonly cost?: number;
		readonly output?: number;
		readonly reasoning?: number;
		readonly thinking?: string;
		readonly model?: string;
		readonly seconds?: number;
	} = {},
) {
	return add(
		c,
		"pi.assistant",
		{
			role: "assistant",
			provider: "anthropic",
			model,
			api: "anthropic-messages",
			content: [
				...(thinking === "" ? [] : [{ type: "thinking", thinking }]),
				...(text === "" ? [] : [{ type: "text", text }]),
				...calls.map((call) => ({ type: "toolCall", name: "bash", arguments: { command: "ls" }, ...call })),
			],
			usage: {
				input: 10,
				output,
				cacheRead: 1000,
				cacheWrite: 20,
				totalTokens: 1030 + output,
				...(reasoning === undefined ? {} : { reasoning }),
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
			},
			stopReason: stop ?? (calls.length === 0 ? "stop" : "toolUse"),
			durationMs: seconds * 1000,
		},
		undefined,
		seconds,
	);
}

export const result = (
	c: Chat,
	id: string,
	text: string,
	{
		name = "bash",
		isError = false,
		code,
	}: { readonly name?: string; readonly isError?: boolean; readonly code?: string } = {},
) =>
	add(
		c,
		"pi.tool-result",
		{
			role: "toolResult",
			toolCallId: id,
			toolName: name,
			content: [{ type: "text", text }],
			isError,
			durationMs: 200,
		},
		{ diagnostics: code === undefined ? [] : [{ code }] },
	);

export const shortened = (c: Chat) =>
	add(c, "pi.compaction", { role: "user", content: [{ type: "text", text: "so far" }] }, { reason: "threshold" });
export const system = (c: Chat) =>
	add(c, "pi.system", { role: "system", content: "", sections: { identity: "You help." } });
/** A line between that starts nothing. */
export const notice = (c: Chat) =>
	add(c, "pi.things.request-status", { role: "user", content: "resolved" }, { status: "resolved" });
