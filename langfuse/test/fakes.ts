// Stand-ins on this machine for Langfuse, Jev and fnox, and the variables that name them. Nothing here reaches his.

import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKES } from "../env.ts";
import type { Span } from "../record.ts";
import type { Observation } from "../weekly/telling.ts";

export type FakeScore = {
	readonly id: string;
	readonly traceId: string;
	readonly name: string;
	readonly value: unknown;
	readonly timestamp: string;
	readonly comment?: string;
};
export type JevAsked = {
	readonly state: Record<string, string>;
	readonly questions: Record<string, { readonly type: string }>;
	readonly provider: unknown;
	readonly body: string;
};

export type Fakes = {
	readonly dir: string;
	/** By span, as Langfuse keeps them: the last one written wins. */
	readonly spans: Map<string, Span>;
	/** By id, name and date, as Langfuse replaces them. */
	readonly scores: Map<string, FakeScore>;
	/** How many requests brought each span. */
	readonly brought: Map<string, number>;
	readonly asked: JevAsked[];
	/** How Langfuse answers: as usual, with an error's number, or not at all. */
	langfuse: "usual" | "down" | number;
	/** Refuses every request that holds this text. */
	refuses: string;
	jev: "usual" | "slow" | number;
	/** What Jev says of a next message; a test's own when it needs one. */
	judge: (state: Record<string, string>, question: string) => number | string;
	/** Changes what fnox gives for a key; `""`: it isn't there. */
	key(name: string, value: string): void;
	attribute(span: Span | undefined, key: string): string | undefined;
	named(name: string): Span[];
	/** A trace as Langfuse gives it back. */
	observations(trace: string): Observation[];
	/** The scores of its own evaluators. */
	trial: unknown[];
	/** What was shown on the desktop. */
	notified(): string;
	close(): Promise<void>;
};

const port = (server: Server) => (server.address() as AddressInfo).port;
const listen = (server: Server) => new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

export async function fakes(): Promise<Fakes> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "langfuse-test-")));
	mkdirSync(join(dir, "keys"));
	mkdirSync(join(dir, "reports"));
	const langfuse = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			if (f.langfuse === "down") return void request.socket.destroy();
			if (typeof f.langfuse === "number") return void response.writeHead(f.langfuse).end("{}");
			if (request.headers.authorization !== `Basic ${Buffer.from("pk-made-up:sk-made-up").toString("base64")}`)
				return void response.writeHead(401).end("{}");
			if (f.refuses !== "" && body.includes(f.refuses)) return void response.writeHead(400).end("{}");
			const url = request.url ?? "";
			if (url === "/api/public/projects")
				return void response.end(JSON.stringify({ data: [{ id: "project-1", name: "pi-roam" }] }));
			if (url === "/api/public/otel/v1/traces") {
				for (const { scopeSpans } of JSON.parse(body).resourceSpans)
					for (const { spans } of scopeSpans)
						for (const span of spans as Span[]) {
							f.spans.set(`${span.traceId}/${span.spanId}`, span);
							f.brought.set(span.spanId, (f.brought.get(span.spanId) ?? 0) + 1);
						}
				return void response.end("{}");
			}
			if (url === "/api/public/scores" && request.method === "POST") {
				const score = JSON.parse(body) as FakeScore;
				f.scores.set(`${score.id}/${score.name}/${score.timestamp}`, score);
				return void response.end(JSON.stringify({ id: score.id }));
			}
			if (url.startsWith("/api/public/scores/") && request.method === "DELETE") {
				const id = decodeURIComponent(url.slice("/api/public/scores/".length));
				for (const [key, score] of f.scores) if (score.id === id) f.scores.delete(key);
				return void response.writeHead(202).end("{}");
			}
			if (url.startsWith("/api/public/v2/observations?"))
				return void response.end(
					JSON.stringify({ data: f.observations(new URL(url, "http://x").searchParams.get("traceId")!) }),
				);
			if (url.startsWith("/api/public/v3/scores?"))
				return void response.end(JSON.stringify({ data: f.trial, meta: {} }));
			response.writeHead(404).end("{}");
		});
	});
	const jev = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", async () => {
			const { state, questions, provider } = JSON.parse(body);
			f.asked.push({ state, questions, provider, body });
			if (f.jev === "slow") await new Promise((done) => setTimeout(done, 3_000));
			if (typeof f.jev === "number") return void response.writeHead(f.jev).end("{}");
			const answers = Object.fromEntries(
				Object.entries(questions as Record<string, { type: string }>).map(([name, { type }]) => {
					const said = f.judge(state, name);
					return [name, type === "choice" ? { type, choice: said } : { type, noul: said }];
				}),
			);
			response.end(JSON.stringify({ answers, usage: { cost: 0.0001 } }));
		});
	});
	await Promise.all([listen(langfuse), listen(jev)]);
	const fnox = join(dir, "fnox");
	writeFileSync(fnox, `#!/bin/sh\nfor last; do :; done\nf="${dir}/keys/$last"; [ -s "$f" ] && cat "$f" || exit 1\n`);
	chmodSync(fnox, 0o755);
	const notify = join(dir, "notify");
	writeFileSync(notify, `#!/bin/sh\nprintf '%s\\n' "$@" >> "${dir}/notified"\n`);
	chmodSync(notify, 0o755);
	const names: Record<string, string> = {
		[FAKES.langfuse]: `http://127.0.0.1:${port(langfuse)}`,
		[FAKES.jev]: `http://127.0.0.1:${port(jev)}`,
		[FAKES.fnox]: fnox,
		[FAKES.reports]: join(dir, "reports"),
		[FAKES.rules]: join(dir, "rules.md"),
		[FAKES.notify]: notify,
		[FAKES.look]: "100",
		[FAKES.first]: "200",
	};
	const before = Object.fromEntries(Object.keys(names).map((name) => [name, process.env[name]]));
	Object.assign(process.env, names);
	const f: Fakes = {
		dir,
		spans: new Map(),
		scores: new Map(),
		brought: new Map(),
		asked: [],
		langfuse: "usual",
		refuses: "",
		jev: "usual",
		judge: (state, question) =>
			question === "corrected"
				? /\b(?:wrong|doesn't work|can't see)\b/i.test(state.next_message ?? "")
					? 0.95
					: 0.04
				: question === "unclear"
					? /\bwhat do you mean\b/i.test(state.next_message ?? "")
						? 0.9
						: 0.05
					: "wrong",
		key: (name, value) => writeFileSync(join(dir, "keys", name), value),
		attribute: (span, key) => {
			const value = span?.attributes.find((each) => each.key === key)?.value;
			return value !== undefined && "stringValue" in value ? value.stringValue : undefined;
		},
		named: (name) => [...f.spans.values()].filter((span) => span.name === name),
		trial: [],
		notified: () => (existsSync(join(dir, "notified")) ? readFileSync(join(dir, "notified"), "utf8") : ""),
		observations: (trace) =>
			[...f.spans.values()]
				.filter(({ traceId }) => traceId === trace)
				.map((span) => ({
					id: span.spanId,
					parentObservationId: span.parentSpanId ?? null,
					type: f.attribute(span, "langfuse.observation.type")!.toUpperCase(),
					name: span.name,
					level: f.attribute(span, "langfuse.observation.level") ?? "DEFAULT",
					startTime: new Date(Number(BigInt(span.startTimeUnixNano) / 1_000_000n)).toISOString(),
					input: f.attribute(span, "langfuse.observation.input"),
					output: f.attribute(span, "langfuse.observation.output"),
					metadata: { words: f.attribute(span, "langfuse.observation.metadata.words") },
				})),
		close: async () => {
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
			for (const server of [langfuse, jev]) {
				server.closeAllConnections();
				await new Promise((done) => server.close(done));
			}
			rmSync(dir, { recursive: true, force: true });
		},
	};
	f.key("LANGFUSE_PI_ROAM_PUBLIC_KEY", "pk-made-up");
	f.key("LANGFUSE_PI_ROAM_SECRET_KEY", "sk-made-up");
	f.key("OPENROUTER_API_KEY", "a-made-up-key");
	return f;
}
