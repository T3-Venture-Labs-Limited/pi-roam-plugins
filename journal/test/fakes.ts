// A made-up vault for tests and throwaway Pis: a template, a few days, stories and exercises. Nothing of his is in it.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dayAfter } from "../when.ts";

export const HABITS = ["Morning walk", "Water the plants", "Read", "Tidy desk"] as const;

export const TEMPLATE = `---
type: daily
date: {{date}}
day: {{date:dddd}}
tags:
  - daily
---

# {{date}}

## 1. Habits
${HABITS.map((habit) => `- [ ] ${habit}`).join("\n")}

---

## Journal
Anything on your mind.

- 

## Plan
**Main thing today:**

**First move:**

## Wrap up
- One thing to keep:

---

> [!tip]- If stuck
> - What was good?
`;

/** A note as he would keep it: from the template, with `ticked` habits and `body` under Journal. */
export function noteOf(day: string, ticked: readonly number[] = [], body = "- "): string {
	return TEMPLATE.replaceAll("{{date:dddd}}", "Someday")
		.replaceAll("{{date}}", day)
		.split("\n")
		.map((line) => {
			const at = HABITS.findIndex((habit) => line === `- [ ] ${habit}`);
			return ticked.includes(at) ? line.replace("[ ]", "[x]") : line;
		})
		.join("\n")
		.replace("\n- \n", `\n${body}\n`);
}

const story = (id: string, title: string, question: string) =>
	`## ${title}\n- id: ${id}\n- themes: starting, patience\n- source: A made-up book, page ${id.length}\n- link: https://example.test/${id}\n- question: ${question}\n\nOnce there was a ${title.toLowerCase()}. It took its time.\n\nThen it was done.\n`;

export const STORIES = `---\ntype: guide\n---\n\n# Stories\n\nA made-up list.\n\n${[
	story("lamp", "Lamp", "What is still in the dark?"),
	story("bridge", "Bridge", "Who waits on the other side?"),
	story("well", "Well", "Where do you dig too shallow?"),
	story("kite", "Kite", "What holds you?"),
].join("\n")}`;

const exercise = (id: string, title: string, when: string) =>
	`## ${title}\n- id: ${id}\n- when: ${when}\n- minutes: 2\n- themes: rest\n- source: A made-up handbook\n- link:\n\nSit down and do this slowly.\n`;

export const EXERCISES = `# Exercises\n\n${[
	exercise("plan", "Plan one thing", "morning"),
	exercise("breathe", "Breathe slowly", "evening"),
	exercise("phone", "Phone in the hall", "both"),
].join("\n")}`;

/** Writes the vault into `folder`; `days`: notes by day. */
export async function makeVault(folder: string, days: Readonly<Record<string, string>> = {}): Promise<string> {
	const journal = join(folder, "Journal");
	await mkdir(journal, { recursive: true });
	await mkdir(join(folder, "Templates"), { recursive: true });
	await writeFile(join(folder, "Templates", "Daily Template.md"), TEMPLATE);
	await writeFile(join(journal, "Stories.md"), STORIES);
	await writeFile(join(journal, "Exercises.md"), EXERCISES);
	for (const [day, text] of Object.entries(days)) await writeFile(join(journal, `${day}.md`), text);
	return journal;
}

/** Made-up days up to `last`: a month in which two habits go together. */
export function manyDays(last: string, count = 40): Record<string, string> {
	const days: Record<string, string> = {};
	for (let at = 0; at < count; at++) {
		// Every seventh day there is no note.
		if (at % 7 === 3) continue;
		const day = dayAfter(last, -at);
		const early = at % 3 !== 0;
		const ticked = [...(early ? [0, 1] : at % 6 === 0 ? [1] : []), ...(at % 2 === 0 ? [3] : [])];
		const kept = at === 0 ? "" : `\n\n### Evening\n\n- Promise kept: ${["yes", "partly", "no"][at % 3]}.`;
		const body = `### Morning\n\n- A made-up thought of day ${at}.\n- Promise: When I finish my coffee, I will write page ${at}.${kept}`;
		days[day] = noteOf(day, ticked, at % 5 === 4 ? "- Only a line of my own." : body);
	}
	return days;
}
