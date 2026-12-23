// The steps of a check-in, and what the page fills in for them.

import type { Slot } from "../note.ts";
import type { Today } from "../own.ts";

/** A screen of a check-in. The last one shows what was saved. */
export type Step =
	| "hello"
	| "arrive"
	| "story"
	| "question"
	| "promise"
	| "kept"
	| "line"
	| "habits"
	| "exercise"
	| "done";

/** The steps of `slot` today: one whose material is missing is left out. */
export function stepsOf(slot: Slot, today: Today, short: boolean): readonly Step[] {
	if (slot === "evening") {
		return [
			...(today.promise.text === "" ? [] : (["kept"] as const)),
			"line",
			...(today.habits.length === 0 ? [] : (["habits"] as const)),
			...(today.exercise === null ? [] : (["exercise"] as const)),
			"done",
		];
	}
	if (short) return ["hello", "promise", "done"];
	return [
		"hello",
		"arrive",
		...(today.story === null ? [] : (["story"] as const)),
		...(today.question === "" ? [] : (["question"] as const)),
		"promise",
		...(today.habits.length === 0 ? [] : (["habits"] as const)),
		"done",
	];
}

/** The step he is at: one that isn't there any more is the first. */
export const stepAt = (steps: readonly Step[], step: string): number => Math.max(0, steps.indexOf(step as Step));
