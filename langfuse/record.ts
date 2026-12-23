// A run as Langfuse keeps it: OpenTelemetry spans in JSON. The form was tried on Langfuse 4.103.0 (design, decision 3): a
// root with the request and the answer; `conversation`, which holds the whole run once, for reading; each model reply with
// its numbers only; each tool call with its input and result. Every text is masked here, before anything leaves the chat's
// own process. Ids come from the entries, so the same run always gets the same ids.

import { createHash } from "node:crypto";
import { setImmediate as breathe } from "node:timers/promises";
import type { AssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { type Arrivals, type Figures, figuresOf, modelOf, nestedOf } from "./figures.ts";
import { cut, masked, maskedDeep } from "./masking.ts";
import { answerOf, type Run, resultOf, type Step, wordsOf } from "./runs.ts";

/** What is known of the chat a run is in. */
export type About = {
	readonly session: string;
	readonly conversation: string;
	/** The chat's name, and the project it lives in (`""`: none). */
	readonly chat: string;
	readonly project: string;
	/** The run that started this one, for a helper's (`""`: none). */
	readonly parent: string;
	/** Read from the past: its waits were never measured. */
	readonly imported: boolean;
	/** What Pi Roam spent on the chat beside its replies since the run before: shortening it, keeping its cache warm. */
	readonly upkeep: number;
};

type Value =
	| { readonly stringValue: string }
	| { readonly arrayValue: { readonly values: readonly { readonly stringValue: string }[] } };
export type Span = {
	readonly traceId: string;
	readonly spanId: string;
	readonly parentSpanId?: string;
	readonly name: string;
	readonly kind: 1;
	readonly startTimeUnixNano: string;
	readonly endTimeUnixNano: string;
	readonly attributes: readonly { readonly key: string; readonly value: Value }[];
};

export type Recorded = { readonly trace: string; readonly figures: Figures; readonly spans: readonly Span[] };

const hex = (text: string, length: number) => createHash("sha256").update(text).digest("hex").slice(0, length);

/** A run's id in Langfuse. */
export const traceOf = (session: string, conversation: string, first: number): string =>
	hex(`${session}/${conversation}/${first}`, 32);

const nano = (ms: number): string => `${Math.round(ms)}000000`;
const O = "langfuse.observation.";
/** A tool's result inside `conversation`: whole it is with its own call. In a long run shorter still. */
const RESULT_MAX = 2_000;
/** What all of `conversation` may hold: Langfuse reads a run of a million characters at most. */
const TALK_MAX = 500_000;
/** What any one input or output may hold beside it: a call's arguments can be many long texts. */
const VALUE_MAX = 100_000;
/** The longest span, as JSON: a larger one the server's side refuses (`own.ts`, `RunFeed.put`). */
export const SPAN_MAX = 700_000;
const TOO_LONG = "[too long to keep]";
const NAME_MAX = 120;
const NESTED_MAX = 100;

const WHO: Readonly<Record<Run["start"]["by"], string>> = {
	person: "owner",
	helper: "helper",
	agent: "agent",
	plugin: "automation",
	unknown: "unknown",
};

type Told = {
	readonly name: string;
	readonly from: number;
	readonly to: number;
	readonly key: string;
	readonly parent?: string;
	readonly type: "agent" | "generation" | "tool" | "span" | "event";
	readonly input?: unknown;
	readonly output?: unknown;
	readonly metadata?: Readonly<Record<string, unknown>>;
	readonly more?: Readonly<Record<string, unknown>>;
	readonly failed?: string | undefined;
};

/** Makes spans of one run: every one says which chat, project and starter it is of, as Langfuse filters by span. */
function spanMaker(trace: string, about: About, tags: readonly string[]) {
	const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
	const shared: Record<string, unknown> = {
		"langfuse.session.id": about.session,
		"langfuse.trace.name": masked(about.chat, "stored", NAME_MAX) || "chat",
	};
	const root = hex(trace, 16);
	return ({ name, from, to, key, parent, type, input, output, metadata = {}, more = {}, failed }: Told): Span => {
		const values: Record<string, unknown> = {
			...shared,
			[`${O}type`]: type,
			...(input === undefined ? {} : { [`${O}input`]: input }),
			...(output === undefined ? {} : { [`${O}output`]: output }),
			...(failed === undefined ? {} : { [`${O}level`]: "ERROR", [`${O}status_message`]: failed }),
			...Object.fromEntries(Object.entries(metadata).map(([field, value]) => [`${O}metadata.${field}`, value])),
			...more,
		};
		return {
			traceId: trace,
			spanId: key === "root" ? root : hex(`${trace}/${key}`, 16),
			...(key === "root" ? {} : { parentSpanId: parent === undefined ? root : hex(`${trace}/${parent}`, 16) }),
			name: masked(name, "stored", NAME_MAX),
			kind: 1,
			startTimeUnixNano: nano(from),
			endTimeUnixNano: nano(Math.max(from, to)),
			attributes: [
				...Object.entries(values)
					.filter(([, value]) => value !== undefined)
					.map(([field, value]) => ({ key: field, value: { stringValue: text(value) } })),
				{
					key: "langfuse.trace.tags",
					value: { arrayValue: { values: tags.map((tag) => ({ stringValue: tag })) } },
				},
			],
		};
	};
}

/** Lets the chat's own work go on between two pieces of ours. */
const PIECE_MS = 15;

/** `run` as spans, with its figures. */
export async function recordOf(run: Run, about: About, arrivals: Arrivals = new Map()): Promise<Recorded> {
	const trace = traceOf(about.session, about.conversation, run.start.entry);
	const figures = figuresOf(run, arrivals);
	const tags = [
		`by:${WHO[run.start.by]}`,
		...(about.project === "" ? [] : [`project:${masked(about.project, "stored", 60)}`]),
		...figures.models.map(({ model }) => `model:${model}`),
		...(about.imported ? ["imported"] : []),
	];
	const make = spanMaker(trace, about, tags);
	const spans: Span[] = [];
	const from = run.start.at;
	const to = run.endedAt;
	const request = masked(run.start.text);
	const answer = masked(answerOf(run)?.text ?? "");

	spans.push(
		make({
			name: "run",
			key: "root",
			type: "agent",
			from,
			to,
			input: request,
			output: answer,
			failed: run.ending === "failed" ? "The model gave no answer." : undefined,
			metadata: {
				started_by: WHO[run.start.by],
				ending: run.ending,
				project: about.project,
				conversation: about.conversation,
				...(about.parent === "" ? {} : { started_by_run: about.parent }),
				...(figures.waitMs === null ? {} : { wait_ms: figures.waitMs }),
				tool_calls: figures.calls,
				messages_while_working: figures.during,
				...(figures.stuck === "" ? {} : { stuck_on: figures.stuck }),
			},
		}),
	);

	let since = performance.now();
	const pause = async () => {
		if (performance.now() - since < PIECE_MS) return;
		await breathe();
		since = performance.now();
	};

	/** The run after its first message, as `conversation` holds it, each of its texts cut to `each`. */
	const talk: ((each: number) => unknown)[] = [];
	const asked = new Map<string, { readonly input: unknown; readonly at: number }>();
	for (const step of run.steps) {
		await pause();
		if (step.kind === "reply") {
			const { message, entry } = step;
			const end = message.timestamp + (message.durationMs ?? 0);
			const words = masked(wordsOf(message));
			const calls = message.content.flatMap((part) => (part.type === "toolCall" ? [part] : []));
			for (const call of calls) asked.set(call.id, { input: short(maskedDeep(call.arguments)), at: end });
			spans.push(make(replySpan(message, entry, end, words, arrivals)));
			talk.push((each) => ({
				role: "assistant",
				content: cut(words, Math.max(each, 1_000)),
				...(calls.length === 0
					? {}
					: {
							tool_calls: calls.map(({ id, name }) => ({
								id,
								type: "function",
								function: { name, arguments: cut(JSON.stringify(asked.get(id)?.input ?? {}), each) },
							})),
						}),
			}));
		} else if (step.kind === "result") {
			const { message, entry } = step;
			const call = asked.get(message.toolCallId);
			const output = masked(resultOf(message));
			const start =
				message.durationMs === undefined ? (call?.at ?? message.timestamp) : message.timestamp - message.durationMs;
			spans.push(
				make({
					name: message.toolName,
					key: `${entry}`,
					type: "tool",
					from: start,
					to: message.timestamp,
					input: call?.input ?? {},
					output,
					failed: message.isError ? cut(output, 300) || "failed" : undefined,
				}),
			);
			for (const [index, nested] of nestedOf(message).slice(0, NESTED_MAX).entries())
				spans.push(
					make({
						name: nested.name,
						key: `${entry}/${index}`,
						parent: `${entry}`,
						type: "tool",
						from: start,
						to: start + (nested.durationMs ?? 0),
						input: short(maskedDeep(nested.arguments ?? {})),
						failed: nested.status === "ok" ? undefined : masked(nested.error ?? nested.status, "stored", 500),
					}),
				);
			talk.push((each) => ({
				role: "tool",
				tool_call_id: message.toolCallId,
				name: message.toolName,
				content: cut(output, each),
			}));
		} else if (step.kind === "said") {
			const { said } = step;
			const text = masked(said.text);
			spans.push(
				make({
					name: "message while working",
					key: `${said.entry}`,
					type: "event",
					from: said.at,
					to: said.at,
					input: text,
				}),
			);
			talk.push(() => ({ role: "user", content: text }));
		} else spans.push(make({ name: step.name, key: `${step.entry}`, type: "event", from: step.at, to: step.at }));
	}
	const conversation = (output: unknown) =>
		make({
			name: "conversation",
			key: "conversation",
			type: "generation",
			from,
			to,
			input: [{ role: "user", content: request }],
			output,
		});
	// Quotes and line ends grow as JSON within JSON, so what fits is found by trying.
	for (let each = RESULT_MAX; ; each = Math.floor(each / 2)) {
		await pause();
		const whole = conversation(each < 30 ? TOO_LONG : talk.map((part) => part(each)));
		if (each >= 30 && JSON.stringify(whole).length > TALK_MAX) continue;
		spans.push(whole);
		break;
	}
	if (run.start.by === "person" && run.ending === "answered") {
		await pause();
		spans.push(make({ name: "short", key: "short", type: "span", from, to, input: shortOf(run) }));
	}
	if (about.upkeep > 0)
		spans.push(
			make({
				name: "chat upkeep",
				key: "upkeep",
				type: "generation",
				from: to,
				to,
				more: { [`${O}cost_details`]: { total: about.upkeep } },
			}),
		);
	return { trace, figures, spans: spans.map((span) => fitting(span)) };
}

/** `value`, or its beginning and end as text when it is too long. */
function short(value: unknown): unknown {
	const text = JSON.stringify(value) ?? "";
	return text.length <= VALUE_MAX ? value : cut(text);
}

/** `span`, or the same without its texts when nothing would take it. */
function fitting(span: Span): Span {
	if (JSON.stringify(span).length <= SPAN_MAX) return span;
	return {
		...span,
		attributes: span.attributes.map((each) =>
			"stringValue" in each.value && each.value.stringValue.length > 1_000
				? { key: each.key, value: { stringValue: TOO_LONG } }
				: each,
		),
	};
}

function replySpan(message: AssistantMessage, entry: number, end: number, words: string, arrivals: Arrivals): Told {
	const { usage } = message;
	const first = arrivals.get(message.timestamp)?.first;
	const thought = message.content.flatMap((part) => (part.type === "thinking" ? [part.thinking] : [])).join("\n");
	return {
		name: modelOf(message),
		key: `${entry}`,
		type: "generation",
		from: message.timestamp,
		to: end,
		failed:
			message.stopReason === "error"
				? masked(message.errorMessage ?? "The model failed.", "stored", 1_000)
				: undefined,
		metadata: {
			stop: message.stopReason,
			words: cut(words, RESULT_MAX),
			...(thought === "" ? {} : { thought: masked(thought, "stored", RESULT_MAX) }),
			...(message.thinkingLevel === undefined ? {} : { thinking_level: message.thinkingLevel }),
		},
		more: {
			[`${O}model.name`]: modelOf(message),
			[`${O}usage_details`]: {
				input: usage.input,
				output: usage.output,
				cache_read_input_tokens: usage.cacheRead,
				cache_creation_input_tokens: usage.cacheWrite,
			},
			[`${O}cost_details`]: { total: usage.cost.total },
			...(first === undefined
				? {}
				: { [`${O}completion_start_time`]: JSON.stringify(new Date(first).toISOString()) }),
		},
	};
}

/** What Jev may see of a run at most (design, decision 7). */
const SHORT = { request: 3_000, answer: 5_000, next: 1_500, steps: 20_000, input: 200, output: 160 } as const;

/** A run in short, masked for Jev: the request, a line for each step, the answer. */
export function shortOf(run: Run): { readonly request: string; readonly steps: string; readonly answer: string } {
	const asked = new Map<string, unknown>();
	const lines = run.steps.flatMap((step: Step) => {
		if (step.kind === "reply") {
			for (const part of step.message.content) if (part.type === "toolCall") asked.set(part.id, part.arguments);
			return [];
		}
		if (step.kind === "said") return [`message from the user: ${masked(step.said.text, "sent", 300)}`];
		if (step.kind === "note") return [step.name];
		const { message } = step;
		const input = cut(
			JSON.stringify(maskedDeep(asked.get(message.toolCallId) ?? {}, "sent", SHORT.input)),
			SHORT.input,
		);
		return [
			`${message.isError ? "FAILED " : ""}${message.toolName}: ${input}\n  -> ${masked(resultOf(message), "sent", SHORT.output)}`,
		];
	});
	return {
		request: masked(run.start.text, "sent", SHORT.request),
		steps: cut(lines.join("\n"), SHORT.steps),
		answer: masked(answerOf(run)?.text ?? "", "sent", SHORT.answer),
	};
}

/** What Jev needs to say how he took an answer: his request, the answer, and what he wrote next. */
export type Reply = { readonly request: string; readonly answer: string; readonly next: string };

export const replyTo = (before: Run, next: string): Reply => ({
	request: masked(before.start.text, "sent", SHORT.request),
	answer: masked(answerOf(before)?.text ?? "", "sent", SHORT.answer),
	next: masked(next, "sent", SHORT.next),
});

/** The span that puts his next message with the run it is about, for Langfuse's own evaluators. */
export function replySpanOf(trace: string, about: About, reply: Reply, at: number): Span {
	return spanMaker(
		trace,
		about,
		[],
	)({
		name: "reply",
		key: "reply",
		type: "span",
		from: at,
		to: at,
		input: { previous_answer: reply.answer, user_message: reply.next },
	});
}
