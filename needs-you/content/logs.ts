// The files he and his agents keep for each side: the Playbook, the Feedback log and the Post log. The plugin reads them
// for the agents and writes in them itself: a line for each idea, each decision and each rule. Whatever else is in them
// stays as it is. Each file has a form of its own, the one it has had since November.

import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Side } from "../sides.ts";
import { accountOf } from "./accounts.ts";

const FILES = { playbook: "Playbook.md", feedback: "Feedback log.md", posts: "Post log.md" } as const;
type File = keyof typeof FILES;

const pathOf = (side: Side, file: File): string => join(accountOf(side).folder, FILES[file]);

/** A file's text; `undefined`: it isn't there. */
export async function readLog(side: Side, file: File): Promise<string | undefined> {
	try {
		return await readFile(pathOf(side, file), "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}

/** One change at a time: two in a row would both start from the older text. */
let last: Promise<unknown> = Promise.resolve();

/** How often a change begins again because someone else saved the file meanwhile. */
const TRIES = 5;

/**
 * Puts `after` in the place of `before`; `false`: the file changed since it was read. In the vault the new text takes the
 * file's place in one step, so a stop never leaves half a file. On the shared drive a save is one step by itself and
 * keeps the version before, which a file put in its place would lose.
 */
async function put(side: Side, path: string, before: string, after: string): Promise<boolean> {
	const aside = side === "personal" ? `${path}.${process.pid}.tmp` : undefined;
	if (aside !== undefined) await writeFile(aside, after, { mode: (await stat(path)).mode & 0o777 });
	if ((await readFile(path, "utf8")) !== before) {
		if (aside !== undefined) await rm(aside, { force: true });
		return false;
	}
	if (aside === undefined) await writeFile(path, after);
	else await rename(aside, path);
	return true;
}

/** Changes a file. `false`: it isn't there now (its drive may be away), or others keep saving it: nothing was written. */
function changed(side: Side, file: File, change: (text: string) => string): Promise<boolean> {
	const next = last.then(async () => {
		for (let tried = 0; tried < TRIES; tried++) {
			const text = await readLog(side, file);
			if (text === undefined) return false;
			const after = change(text);
			if (after === text || (await put(side, pathOf(side, file), text, after))) return true;
		}
		return false;
	});
	last = next.catch(() => {});
	return next;
}

/** Text as one line that breaks none of the forms: no line ends, no table marks. */
export const inOneLine = (text: string): string =>
	text
		.replace(/\s+/g, " ")
		.replace(/\s*\|\s*/g, " / ")
		.replaceAll(" · ", ", ")
		.trim();

/** Puts `line` before the newest entry; in a file without entries at the end. */
function onTop(text: string, line: string): string {
	const at = text.search(/^- 20\d\d-/m);
	if (at < 0) return `${text.trimEnd()}\n\n${line}\n`;
	return `${text.slice(0, at)}${line}\n${text.slice(at)}`;
}

/** What a log says of an idea. */
export type Logged = {
	readonly day: string;
	/** Its number of the day, from 1. */
	readonly number: number;
	readonly topic: string;
	readonly pillar: string;
	readonly source: string;
	/** Where it goes: `X + LinkedIn`, or one of them. */
	readonly on: string;
};

const isCompany = (side: Side): boolean => side === "company";

/** Notes a new idea in the Post log, so that its topic doesn't come again. */
export function logIdea(side: Side, idea: Logged): Promise<boolean> {
	const topic = inOneLine(idea.topic);
	const pillar = inOneLine(idea.pillar);
	return changed(side, "posts", (text) =>
		isCompany(side)
			? `${text.trimEnd()}\n| ${idea.day} | ${idea.number} | ${pillar} | ${topic} | proposed | |\n`
			: onTop(text, `- ${idea.day} · ${topic} · ${pillar} · proposed · — · ${idea.source}`),
	);
}

/** Notes what became of an idea in the Post log: in its own line, whatever else he changed there. */
export function logOutcome(side: Side, { day, topic }: Logged, outcome: string, link: string): Promise<boolean> {
	const name = inOneLine(topic);
	return changed(side, "posts", (text) =>
		text
			.split("\n")
			.map((line) => {
				if (!isCompany(side)) {
					const parts = line.split(" · ");
					if (parts.length < 6 || parts[0] !== `- ${day}` || parts[1] !== name) return line;
					parts[3] = outcome;
					if (link !== "") parts[4] = link;
					return parts.join(" · ");
				}
				const cells = line.split("|");
				if (cells.length < 8 || cells[1]?.trim() !== day || cells[4]?.trim() !== name) return line;
				cells[5] = ` ${outcome} `;
				if (link !== "") cells[6] = ` ${link} `;
				return cells.join("|");
			})
			.join("\n"),
	);
}

/** His word on an idea. */
export type Verdict = "approved" | "edited" | "rejected" | "picture";

/** Notes his decision in the Feedback log, with his own words. */
export function logDecision(
	side: Side,
	idea: Logged,
	today: string,
	verdict: Verdict,
	words: string,
): Promise<boolean> {
	const topic = inOneLine(idea.topic);
	const said = inOneLine(words);
	const line = isCompany(side)
		? `- ${today} · #${idea.number} ${topic} · ${{ approved: "APPROVED", edited: "APPROVED WITH EDITS", rejected: "REJECTED", picture: "ANOTHER PICTURE" }[verdict]} · ${said === "" ? "(no comment)" : `"${said}"`}`
		: `- ${today} · ${topic} · ${idea.on} · ${{ approved: "approved (no edits)", edited: "approved with edits", rejected: "rejected", picture: "asked for another picture" }[verdict]} · ${said === "" ? "—" : `"${said}"`}`;
	return changed(side, "feedback", (text) => onTop(text, line));
}

const RULES = /^## .*rules learned.*$/im;

/** Puts a rule on top of the Playbook's learned rules; `false`: the Playbook has no place for them, or isn't there. */
export async function addRule(side: Side, today: string, rule: string): Promise<boolean> {
	let there = false;
	const written = await changed(side, "playbook", (text) => {
		const heading = RULES.exec(text);
		there = heading !== null;
		if (heading === null) return text;
		const at = heading.index + heading[0].length;
		return `${text.slice(0, at)}\n\n- ${today}: ${inOneLine(rule)}\n${text.slice(at).replace(/^\n+/, "")}`;
	});
	return written && there;
}

/** Takes a rule an agent wrote out of the Playbook again; `false`: it isn't there as it was. */
export async function dropRule(side: Side, rule: string): Promise<boolean> {
	let there = false;
	const words = inOneLine(rule);
	const written = await changed(side, "playbook", (text) => {
		const lines = text.split("\n");
		const at = lines.findIndex((line) => /^- 20\d\d-\d\d-\d\d: /.test(line) && line.slice(14) === words);
		there = at >= 0;
		return there ? lines.toSpliced(at, 1).join("\n") : text;
	});
	return written && there;
}

/**
 * Keeps a finished picture beside the older ones; where it is. `number`: the idea's of its day, as topics can be alike.
 * `beside`: the picture in the draft that is there, which stays as it is.
 */
export async function keepPicture(
	side: Side,
	{ day, number, topic }: { readonly day: string; readonly number: number; readonly topic: string },
	beside: string,
	png: Uint8Array,
): Promise<string> {
	const slug = `${number}-${slugOf(topic)}`;
	const folder = accountOf(side).pictures(day, slug);
	const first = join(folder, `${slug}.png`);
	const path = beside === first ? join(folder, `${slug}-2.png`) : first;
	await mkdir(folder, { recursive: true });
	await writeFile(path, png);
	return path;
}

/** A topic as a file's name. */
export const slugOf = (topic: string): string =>
	topic
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48)
		.replace(/-+$/, "") || "picture";
