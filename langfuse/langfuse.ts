// Langfuse's own API: spans, scores, and which project the keys are for.

import { langfuseUrl } from "./env.ts";
import { KeyError, type Keys, PUBLIC_KEY, SECRET_KEY } from "./keys.ts";
import type { Score } from "./queue.ts";
import type { Observation } from "./weekly/telling.ts";

const TIMEOUT_MS = 30_000;

/** Why Langfuse didn't take something. `refused`: it never will; else it may later. */
export class LangfuseError extends Error {
	readonly refused: boolean;
	constructor(message: string, refused = false) {
		super(message);
		this.refused = refused;
	}
}

export class Langfuse {
	readonly #keys: Keys;
	constructor(keys: Keys) {
		this.#keys = keys;
	}

	/** Sends spans, given as JSON arrays as they were queued. */
	async spans(bodies: readonly string[], signal: AbortSignal): Promise<void> {
		// Put together as text: they were written by us, and parsing megabytes holds up everyone.
		const spans = bodies.map((body) => body.slice(1, -1)).filter((body) => body !== "");
		const body = `{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"pi-roam"}}]},"scopeSpans":[{"scope":{"name":"superdao.langfuse"},"spans":[${spans.join(",")}]}]}]}`;
		await this.#ask("POST", "/api/public/otel/v1/traces", signal, body, { "x-langfuse-ingestion-version": "4" });
	}

	async score(score: Score, signal: AbortSignal): Promise<void> {
		if (score.value === null) {
			// Gone or never there is as good.
			await this.#ask("DELETE", `/api/public/scores/${encodeURIComponent(score.id)}`, signal);
			return;
		}
		const body = {
			id: score.id,
			traceId: score.trace,
			name: score.name,
			value: score.value,
			dataType: score.type,
			timestamp: new Date(score.at).toISOString(),
			...(score.comment === undefined ? {} : { comment: score.comment }),
			...(score.metadata === undefined ? {} : { metadata: score.metadata }),
		};
		await this.#ask("POST", "/api/public/scores", signal, JSON.stringify(body));
	}

	/** The project the keys are for. */
	async project(signal: AbortSignal): Promise<{ readonly id: string; readonly name: string }> {
		const answer = (await this.#ask("GET", "/api/public/projects", signal)) as {
			readonly data?: readonly { readonly id?: unknown; readonly name?: unknown }[];
		};
		const project = answer.data?.[0];
		if (typeof project?.id !== "string" || typeof project.name !== "string")
			throw new LangfuseError("Langfuse didn't say which project the keys are for.");
		return { id: project.id, name: project.name };
	}

	/** What a trace holds, with the agent's words whole. */
	async run(trace: string, signal: AbortSignal): Promise<Observation[]> {
		return this.#all<Observation>(
			`/api/public/v2/observations?traceId=${trace}&limit=1000&fields=core,basic,io,metadata&expandMetadata=words`,
			signal,
		);
	}

	/** The scores of Langfuse's own evaluators on `traces`; without any it only asks whether Langfuse is there. */
	async trial(names: readonly string[], traces: readonly string[], signal: AbortSignal) {
		if (traces.length === 0) await this.project(signal);
		const found: {
			readonly name: string;
			readonly value: unknown;
			readonly timestamp: string;
			readonly subject?: { readonly traceId?: string };
		}[] = [];
		for (let i = 0; i < traces.length; i += 50)
			found.push(
				...(await this.#all<(typeof found)[number]>(
					`/api/public/v3/scores?limit=100&fields=subject&name=${names.join(",")}&traceId=${traces.slice(i, i + 50).join(",")}`,
					signal,
				)),
			);
		return found.flatMap(({ name, value, timestamp, subject }) =>
			typeof value === "number" && subject?.traceId !== undefined
				? [{ name, value, at: Date.parse(timestamp), trace: subject.traceId }]
				: [],
		);
	}

	async #all<T>(path: string, signal: AbortSignal): Promise<T[]> {
		const out: T[] = [];
		let cursor: string | null | undefined;
		do {
			const page = (await this.#ask(
				"GET",
				`${path}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
				signal,
			)) as { readonly data?: readonly T[]; readonly meta?: { readonly cursor?: string | null } } | null;
			out.push(...(page?.data ?? []));
			cursor = page?.meta?.cursor;
		} while (cursor && out.length < 20_000);
		return out;
	}

	/** Any other request, for `evaluators/setup.ts` and tests. */
	ask(method: "GET" | "POST" | "PATCH", path: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
		return this.#ask(method, path, signal, body === undefined ? undefined : JSON.stringify(body));
	}

	async #ask(
		method: string,
		path: string,
		signal: AbortSignal,
		body?: string,
		headers: Readonly<Record<string, string>> = {},
	): Promise<unknown> {
		let user: string;
		try {
			const [name, secret] = await Promise.all([this.#keys.get(PUBLIC_KEY), this.#keys.get(SECRET_KEY)]);
			user = Buffer.from(`${name}:${secret}`).toString("base64");
		} catch (error) {
			throw new LangfuseError(error instanceof KeyError ? error.message : "The Langfuse keys can't be read.");
		}
		let response: Response;
		let text: string;
		try {
			response = await fetch(`${langfuseUrl()}${path}`, {
				method,
				headers: {
					authorization: `Basic ${user}`,
					...(body === undefined ? {} : { "content-type": "application/json" }),
					...headers,
				},
				...(body === undefined ? {} : { body }),
				signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
				// The keys go nowhere else.
				redirect: "error",
			});
			text = await response.text();
		} catch {
			signal.throwIfAborted();
			throw new LangfuseError("Langfuse can't be reached.");
		}
		if (response.status === 401 || response.status === 403) {
			this.#keys.forget(PUBLIC_KEY);
			this.#keys.forget(SECRET_KEY);
			throw new LangfuseError("Langfuse refused the keys in Secrets.");
		}
		if (response.status === 408 || response.status === 429 || response.status >= 500)
			throw new LangfuseError(`Langfuse is busy or in trouble (${response.status}).`);
		if (response.status === 404 && method === "DELETE") return null;
		// Only these say that what was sent is wrong. Any other is about the address or the place: it waits.
		if (!response.ok && ![400, 413, 422].includes(response.status))
			throw new LangfuseError(`Langfuse doesn't answer as it should (${response.status}). Is its address right?`);
		if (!response.ok) throw new LangfuseError(`Langfuse refused it (${response.status}): ${reasonIn(text)}`, true);
		try {
			return text === "" ? null : JSON.parse(text);
		} catch {
			return null;
		}
	}
}

/** What Langfuse says of a refusal: its own words, short. A text of ours it repeats was masked before. */
function reasonIn(text: string): string {
	try {
		const { message } = JSON.parse(text) as { readonly message?: unknown };
		return typeof message === "string" ? message.slice(0, 300) : "no reason given";
	} catch {
		return "no reason given";
	}
}
