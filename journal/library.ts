// The lists of stories and exercises, `Stories.md` and `Exercises.md` in the journal's folder: read as he keeps them. One
// that lacks a field is left out and named, so a slip in the file never hides the rest.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** A story with where it comes from. */
export type Story = {
	readonly id: string;
	readonly title: string;
	readonly themes: readonly string[];
	readonly source: string;
	/** Where it can be read (`""`: nowhere free). */
	readonly link: string;
	/** The question that goes with it. */
	readonly question: string;
	readonly text: string;
};

/** An exercise with where it comes from. */
export type Exercise = Omit<Story, "question"> & { readonly when: string; readonly minutes: number };

/** Both lists. */
export type Library = {
	readonly stories: readonly Story[];
	readonly exercises: readonly Exercise[];
	/** What couldn't be read, in words. */
	readonly problem: string;
};

export const NO_LIBRARY: Library = { stories: [], exercises: [], problem: "" };

type Entry = { readonly title: string; readonly fields: ReadonlyMap<string, string>; readonly text: string };

/** The entries of a list: a heading, its fields as `- name: value`, and text. */
function entriesOf(file: string): Entry[] {
	return file
		.replaceAll("\r\n", "\n")
		.split(/^## +/m)
		.slice(1)
		.map((part) => {
			const [title = "", ...rest] = part.split("\n");
			const fields = new Map<string, string>();
			let at = 0;
			for (; at < rest.length; at++) {
				const found = /^- ([a-z]+):\s*(.*?)\s*$/.exec(rest[at]!);
				if (found !== null) fields.set(found[1]!, found[2]!);
				else if (rest[at]!.trim() !== "" || fields.size > 0) break;
			}
			return { title: title.trim(), fields, text: rest.slice(at).join("\n").trim() };
		});
}

const linkOf = (link: string | undefined): string => (/^https?:\/\/\S+$/.test(link ?? "") ? link! : "");

const common = ({ title, fields, text }: Entry) => ({
	id: fields.get("id") ?? "",
	title,
	themes: (fields.get("themes") ?? "")
		.split(",")
		.map((theme) => theme.trim())
		.filter((theme) => theme !== ""),
	source: fields.get("source") ?? "",
	link: linkOf(fields.get("link")),
	text,
});

function sorted<T extends { readonly id: string; readonly title: string }>(
	entries: readonly T[],
	whole: (entry: T) => boolean,
): { readonly good: readonly T[]; readonly bad: readonly string[] } {
	const seen = new Set<string>();
	const good: T[] = [];
	const bad: string[] = [];
	for (const entry of entries) {
		if (whole(entry) && !seen.has(entry.id)) good.push(entry);
		else bad.push(entry.title);
		seen.add(entry.id);
	}
	return { good, bad };
}

const there = ({ id, title, source, text }: Pick<Story, "id" | "title" | "source" | "text">): boolean =>
	/^[a-z0-9-]{1,60}$/.test(id) && title !== "" && source !== "" && text !== "";

/** The stories of `file`, and the titles of those that lack something. */
export const storiesOf = (file: string) =>
	sorted(
		entriesOf(file).map((entry): Story => ({ ...common(entry), question: entry.fields.get("question") ?? "" })),
		(story) => there(story) && story.question !== "",
	);

/** The exercises of `file`, and the titles of those that lack something. */
export const exercisesOf = (file: string) =>
	sorted(
		entriesOf(file).map(
			(entry): Exercise => ({
				...common(entry),
				when: entry.fields.get("when") ?? "both",
				minutes: Math.min(60, Math.max(1, Math.round(Number(entry.fields.get("minutes")) || 2))),
			}),
		),
		there,
	);

/** Reads both lists in folder `dir`. */
export async function readLibrary(dir: string): Promise<Library> {
	const problems: string[] = [];
	const read = async <T>(name: string, of: (file: string) => { good: readonly T[]; bad: readonly string[] }) => {
		let file: string;
		try {
			file = await readFile(join(dir, name), "utf8");
		} catch {
			problems.push(`${name} can't be read.`);
			return [];
		}
		const { good, bad } = of(file);
		if (bad.length > 0) problems.push(`In ${name} something is missing at: ${bad.slice(0, 5).join(", ")}.`);
		return good;
	};
	const stories = await read("Stories.md", storiesOf);
	const exercises = await read("Exercises.md", exercisesOf);
	return { stories, exercises, problem: problems.join(" ") };
}

/** The longest exercise the evening offers by itself: the evening is short. */
const EVENING_MINUTES = 5;

/** The exercises for an evening, those made for it first. */
export const eveningOnes = (exercises: readonly Exercise[]): readonly Exercise[] => {
	const short = exercises.filter(({ when, minutes }) => when !== "morning" && minutes <= EVENING_MINUTES);
	return [...short.filter(({ when }) => when === "evening"), ...short.filter(({ when }) => when !== "evening")];
};

/** What was offered on the days before, the newest first. */
type Offered = readonly { readonly id: string; readonly day: string }[];

/**
 * The one of `list` to offer next: the one offered longest ago, those never offered first, in the list's order. `barred`:
 * offered since `from`, taken only when nothing else is left; `never`: not at all.
 */
export function nextOf<T extends { readonly id: string }>(
	list: readonly T[],
	{ offered, from, never }: { readonly offered: Offered; readonly from: string; readonly never: readonly string[] },
): T | undefined {
	const last = new Map<string, string>();
	for (const { id, day } of offered) if ((last.get(id) ?? "") < day) last.set(id, day);
	const open = list.filter(({ id }) => !never.includes(id));
	const free = open.filter(({ id }) => (last.get(id) ?? "") < from);
	return (free.length > 0 ? free : open).reduce<T | undefined>(
		(best, each) => (best === undefined || (last.get(each.id) ?? "") < (last.get(best.id) ?? "") ? each : best),
		undefined,
	);
}
