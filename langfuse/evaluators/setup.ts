// Puts Langfuse's two ready-made sets of questions to work in the project `pi-roam`, on trial: each reads a short, masked
// version of a run (`record.ts`: `short`, `reply`), and its scores are named `trial_*`, so they never count in a number.
// Run it again whenever you like: what is there already stays as it is.
//
//   node evaluators/setup.ts          makes what is missing
//   node evaluators/setup.ts off      stops the trial; its scores stay
//
// It needs a connection in Langfuse (Settings, LLM Connections) with the adapter TypeSafe, upstream OpenRouter, whose key
// refuses storage and has a spending limit: Langfuse can't ask for that itself.

import { Keys } from "../keys.ts";
import { Langfuse, LangfuseError } from "../langfuse.ts";
import managed from "./questions.json" with { type: "json" };

type Question = {
	readonly id: string;
	readonly instructions: string;
	readonly criteria?: { readonly true: string; readonly false: string };
};
type Set = { readonly name: string; readonly observation: string; readonly questions: readonly Question[] };
type Page<T> = { readonly data: readonly T[]; readonly meta?: { readonly cursor?: string | null } };
type Rule = { readonly id: string; readonly name: string; readonly enabled: boolean };

const sets: readonly Set[] = managed.sets;
const MODEL = "jev-latest";
const titled = (name: string) => `Trial: ${name}`;

/** Makes the trial's evaluators and rules in Langfuse, or switches the rules off; what it did, a line each. */
export async function setUp(langfuse: Langfuse, on: boolean): Promise<string[]> {
	const signal = AbortSignal.timeout(60_000);
	const said: string[] = [];
	const { name } = await langfuse.project(signal);
	if (name !== "pi-roam") throw new LangfuseError(`The keys are for the project "${name}", not "pi-roam".`);
	const all = async <T>(path: string): Promise<T[]> => {
		const out: T[] = [];
		for (let cursor: string | null | undefined = ""; cursor !== undefined && cursor !== null; ) {
			const page = (await langfuse.ask(
				"GET",
				`${path}?limit=100${cursor === "" ? "" : `&cursor=${encodeURIComponent(cursor)}`}`,
				signal,
			)) as Page<T>;
			out.push(...page.data);
			cursor = page.meta?.cursor;
		}
		return out;
	};
	const rules = await all<Rule>("/api/public/v2/evaluation-rules");
	if (!on) {
		for (const rule of rules.filter(({ name: title, enabled }) => enabled && title.startsWith("Trial: "))) {
			await langfuse.ask("PATCH", `/api/public/v2/evaluation-rules/${rule.id}`, signal, { enabled: false });
			said.push(`off: ${rule.name}`);
		}
		return said.length === 0 ? ["The trial was off already."] : said;
	}
	const connections = (await langfuse.ask("GET", "/api/public/llm-connections?limit=100", signal)) as Page<{
		readonly provider: string;
		readonly adapter: string;
	}>;
	const connection = connections.data.find(({ adapter }) => adapter === "typesafe");
	if (connection === undefined)
		throw new LangfuseError("There is no TypeSafe connection in the project yet (Settings, LLM Connections).");
	const evaluators = await all<{ readonly id: string; readonly name: string }>("/api/public/v2/evaluators");
	for (const { name: title, observation, questions } of sets) {
		let evaluator = evaluators.find((each) => each.name === titled(title));
		if (evaluator === undefined) {
			evaluator = (await langfuse.ask("POST", "/api/public/v2/evaluators", signal, {
				type: "decision_model",
				name: titled(title),
				description: "Langfuse's own questions on a short version of the run. On trial: not in any number.",
				modelConfig: { provider: connection.provider, model: MODEL },
				questions: questions.map(({ id, instructions, criteria }) => ({
					type: "boolean",
					id,
					scoreName: `trial_${id}`,
					instructions,
					...(criteria === undefined
						? {}
						: { criteria: { true: { description: criteria.true }, false: { description: criteria.false } } }),
				})),
				variableMapping: [{ variable: "input", source: "input" }],
			})) as { readonly id: string; readonly name: string };
			said.push(`made: ${evaluator.name}`);
		} else said.push(`there: ${evaluator.name}`);
		const rule = rules.find((each) => each.name === titled(title));
		if (rule === undefined) {
			await langfuse.ask("POST", "/api/public/v2/evaluation-rules", signal, {
				name: titled(title),
				enabled: true,
				sampling: 1,
				filter: [{ type: "stringOptions", column: "name", operator: "any of", value: [observation] }],
				evaluatorAssignments: [{ evaluatorId: evaluator.id }],
			});
			said.push(`on: ${titled(title)}, for each "${observation}"`);
		} else if (!rule.enabled) {
			await langfuse.ask("PATCH", `/api/public/v2/evaluation-rules/${rule.id}`, signal, { enabled: true });
			said.push(`on again: ${rule.name}`);
		} else said.push(`on already: ${rule.name}`);
	}
	return said;
}

if (import.meta.main) {
	try {
		console.log((await setUp(new Langfuse(new Keys()), process.argv[2] !== "off")).join("\n"));
	} catch (error) {
		console.error(error instanceof Error ? error.message : "failed");
		process.exitCode = 1;
	}
}
