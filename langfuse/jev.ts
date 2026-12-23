// Jev, a small model that only judges, through OpenRouter at TypeSafe alone, with storage and training refused. It reads how
// he took an answer: his request, the answer, his next message, all short and masked (`record.ts`), and gives chances.
// What it is asked is fixed here; `WORDING` counts its versions, stored with each verdict.

import { jevUrl } from "./env.ts";
import { JEV_KEY, KeyError, type Keys } from "./keys.ts";
import { REASONS } from "./own.ts";

/** A fixed version, so a chance keeps its meaning. */
export const MODEL = "typesafe/jev-1.14";
export const WORDING = 1;
/** What a token costs, when the answer doesn't say. */
const TOKEN = 0.042e-6;
const TIMEOUT_MS = 20_000;

/** Why there is no verdict, in words that hold nothing of what was asked. */
export class JevError extends Error {
	/** What the question may have cost all the same; -1: it was never answered. */
	readonly cost: number;
	constructor(message: string, cost = -1) {
		super(message);
		this.cost = cost;
	}
}

export type Verdict = {
	readonly corrected: number;
	readonly unclear: number;
	readonly kind: string;
	readonly cost: number;
};

const KINDS: Readonly<Record<(typeof REASONS)[number] | "none", string>> = {
	wrong: "The result is wrong, incomplete or doesn't work.",
	misunderstood: "The agent did something else than the user meant.",
	rule: "The agent ignored an instruction or rule it had.",
	"not-done": "The agent said something was done that wasn't.",
	"too-much": "The agent did more than it was asked.",
	needless: "The agent asked or waited for something it could have gone on with.",
	unclear: "The answer was hard to understand.",
	slow: "It took too long or cost too much.",
	none: "The message corrects nothing.",
};

const QUESTIONS = {
	corrected: {
		type: "noul",
		instructions:
			"Does `next_message` say or show that `previous_answer` was wrong, did not work, or is not what the user asked for?",
		criteria: {
			true: "The user corrects, rejects or reports a failure of the previous answer.",
			false: "The user moves on, answers a question, adds a new wish, chooses an option, or approves.",
		},
	},
	unclear: {
		type: "noul",
		instructions: "Does `next_message` show that the user did not understand something that `previous_answer` says?",
		criteria: {
			true: "The user asks what something in the previous answer means, or asks to have it explained again or more simply.",
			false: "The user understood it, or asks about something new.",
		},
	},
	kind: {
		type: "choice",
		instructions: "If `next_message` corrects `previous_answer`, what was wrong with it?",
		criteria: KINDS,
	},
};

export class Jev {
	readonly #keys: Keys;
	constructor(keys: Keys) {
		this.#keys = keys;
	}

	/** How he took an answer. */
	async ask(
		text: { readonly request: string; readonly answer: string; readonly next: string },
		signal: AbortSignal,
	): Promise<Verdict> {
		let key: string;
		try {
			key = await this.#keys.get(JEV_KEY);
		} catch (error) {
			throw new JevError(error instanceof KeyError ? error.message : `${JEV_KEY} can't be read.`);
		}
		const body = JSON.stringify({
			model: MODEL,
			state: { earlier_request: text.request, previous_answer: text.answer, next_message: text.next },
			questions: QUESTIONS,
			provider: { only: ["typesafe"], allow_fallbacks: false, data_collection: "deny", zdr: true },
		});
		let response: Response;
		try {
			response = await fetch(jevUrl(), {
				method: "POST",
				redirect: "error",
				headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
				body,
				signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
			});
		} catch {
			signal.throwIfAborted();
			throw new JevError("Jev can't be reached.");
		}
		if (!response.ok) {
			await response.body?.cancel();
			if (response.status === 401 || response.status === 403) {
				this.#keys.forget(JEV_KEY);
				throw new JevError(`OpenRouter refused the key ${JEV_KEY} in Secrets.`);
			}
			if (response.status === 402) throw new JevError("The OpenRouter key has no credit left.");
			throw new JevError(`OpenRouter answered with an error (${response.status}).`);
		}
		const { answers, usage } = (await response.json().catch(() => ({}))) as {
			readonly answers?: Readonly<
				Record<string, { readonly noul?: unknown; readonly choice?: unknown } | undefined>
			>;
			readonly usage?: { readonly cost?: unknown };
		};
		const corrected = answers?.corrected?.noul;
		const unclear = answers?.unclear?.noul;
		const cost = typeof usage?.cost === "number" ? usage.cost : (body.length / 4) * TOKEN;
		if (typeof corrected !== "number" || typeof unclear !== "number")
			throw new JevError("Jev's answer could not be read.", cost);
		const kind = answers?.kind?.choice;
		return {
			corrected,
			unclear,
			kind: (REASONS as readonly unknown[]).includes(kind) ? (kind as string) : "",
			cost,
		};
	}
}
