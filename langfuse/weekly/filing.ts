// Files the weekly report in his vault: one note in one folder, a line in that folder's home note and one in the log.
// The one who wrote it read web pages and other people's texts, so nothing in it may reach outside when he opens the
// note: no web address, picture, HTML or code block that Obsidian would run. Links name a run; the address is made here.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { masked, PRIVATE_KEY } from "../masking.ts";

const HOME = "Agent Evaluations Home.md";
const HEADING = "## Weekly reports";

/** What is wrong with a report, for the agent to mend. */
export class ReportError extends Error {}

export type Report = {
	readonly dir: string;
	/** The Monday it is about, and the day it is written, `2026-12-21`. */
	readonly week: string;
	readonly today: string;
	readonly lead: string;
	readonly body: string;
	/** The address of a run's answer; `undefined`: there is no such run. */
	readonly address: (trace: string) => string | undefined;
	/** The runs for him to rate, as he knows them. */
	readonly rate: readonly { readonly trace: string; readonly title: string }[];
};

const RUN = /\]\(run:([0-9a-f]{32})\)/g;
const plain = (text: string): string => text.replace(/[[\]()<>`|\n]/g, " ").trim() || "chat";

/** `text` with its links to runs made whole; refuses what could reach outside. */
function safe(text: string, address: Report["address"]): string {
	const rest = text.replace(RUN, "");
	const found = [
		[/!\[/, "a picture or an embedded note"],
		[/https?:|www\.|\bmailto:|\bobsidian:/i, "an address"],
		[/<\/?[a-z!%]/i, "HTML"],
		[/^\s*(?:>\s*)*(?:[-*+]\s+|\d+[.)]\s+)*\[[^\]]+\]:/m, "a link definition"],
		[/&#|&\w+;/, "a character code"],
		[/\]\((?!#)/, "a link that isn't run:<trace>"],
		[/(?:```|~~~)[ \t]*(?!text\b)[^\s`~]/, "a code block with a language other than text"],
		[/`\s*(?:=|\$=)/, "a query"],
	].find(([pattern]) => (pattern as RegExp).test(rest));
	if (found !== undefined)
		throw new ReportError(
			`The report holds ${found[1]}. Write it without: links go to runs only, as [words](run:<trace>).`,
		);
	return (
		text
			.replace(PRIVATE_KEY, "[removed]")
			.split("\n")
			// Runs were masked when they were recorded; a file it read was not.
			.map((line) => masked(line))
			.join("\n")
			.replace(RUN, (_whole, trace: string) => {
				const to = address(trace);
				if (to === undefined) throw new ReportError(`There is no run ${trace}.`);
				return `](${to})`;
			})
	);
}

/** Writes the note; its name in the vault. The same week again replaces its own note. */
export async function file({ dir, week, today, lead, body, address, rate }: Report): Promise<string> {
	const name = `Weekly Report - ${week}`;
	const short = safe(lead, address).replace(/\s+/g, " ").trim();
	const text = [
		"---",
		"type: evaluation",
		`created: ${today}`,
		`updated: ${today}`,
		"tags: [evaluation, agents, pi-roam, weekly]",
		"made_by: agent-health",
		"---",
		"",
		`# Agents in the week of ${week}`,
		"",
		"> [!summary] In short",
		`> ${short}`,
		"",
		safe(body, address).trim(),
		"",
		...(rate.length === 0
			? []
			: [
					"## Rate these",
					"",
					"Open one and press 👍 or 👎 under its answer. It shows how far the checks can be trusted.",
					"",
					...rate.flatMap(({ trace, title }) => {
						const to = address(trace);
						return to === undefined ? [] : [`- [ ] [${plain(title)}](${to})`];
					}),
					"",
				]),
	].join("\n");
	await mkdir(dir, { recursive: true });
	const path = join(dir, `${name}.md`);
	const before = await read(path);
	if (before !== undefined && !before.includes("\nmade_by: agent-health\n"))
		throw new ReportError(`There is a note "${name}" that somebody else wrote.`);
	await put(path, text);

	const link = `[[Evaluation/Agent Evaluations/${name}|Week of ${week}]]`;
	const home = await read(join(dir, HOME));
	if (home !== undefined && !home.includes(`/${name}|`)) {
		const line = `- ${link}: ${short}`;
		const next = home.includes(`\n${HEADING}\n`)
			? home.replace(`\n${HEADING}\n`, () => `\n${HEADING}\n\n${line}`)
			: home.replace(/\n## /, () => `\n${HEADING}\n\n${line}\n\n## `);
		await put(
			join(dir, HOME),
			next.replace(/^updated: .*$/m, `updated: ${today}`).replace(`${line}\n\n- `, () => `${line}\n- `),
		);
	}
	const log = join(dirname(dir), "log.md");
	const lines = await read(log);
	if (lines !== undefined && !lines.includes(`/${name}|`))
		await put(
			log,
			`${lines.trimEnd()}\n\n- ${today}: Added ${link}, the weekly report on Pi Roam's agents. Suggestions only.\n`,
		);
	return `${name}.md`;
}

const read = (path: string): Promise<string | undefined> => readFile(path, "utf8").catch(() => undefined);

/** Whole or not at all: he may have the note open. */
async function put(path: string, text: string): Promise<void> {
	const beside = `${path}.new`;
	await writeFile(beside, text);
	await rename(beside, path);
}
