// What is remembered, as people, companies, tools and projects with the lines that mention them, and what each is connected
// to. All of it comes from names in the lines; nothing is guessed, so a nickname the notes don't have is missed.

import { withoutOrigin } from "../origin.ts";
import type { LineView, NoteView } from "../own.ts";

/** One remembered line. */
export type Memory = {
	/** Its own among all lines. */
	readonly key: string;
	/** Which one of all lines it is. */
	readonly at: number;
	readonly note: NoteView;
	readonly line: LineView;
	/** Its words, without who said it and without signs. */
	readonly plain: string;
};

/** Something on the map. */
export type Place = {
	/** Its own among all places, also in the address. */
	readonly id: string;
	readonly kind: "about" | "project" | "thing";
	readonly name: string;
	/** What it is, in the notes' own word: person, service. */
	readonly sort: string;
	/** What the notes say of it. */
	readonly about: string;
	/** The note of a project or of himself. */
	readonly note: NoteView | undefined;
	/** The lines in it or about it: a thing's own line first, then the newest. */
	readonly memories: readonly Memory[];
	/** What it is connected to: projects first. */
	readonly near: readonly Place[];
};

export type World = {
	readonly memories: readonly Memory[];
	/** By id. */
	readonly places: ReadonlyMap<string, Place>;
	readonly self: Place | undefined;
	readonly projects: readonly Place[];
	/** The things that belong to a project, by its id, and those that belong to none. */
	readonly around: ReadonlyMap<string, readonly Place[]>;
	readonly free: readonly Place[];
	/** Cuts `text` where it names a place. */
	named(text: string): readonly { readonly text: string; readonly place?: Place }[];
};

/** The most things shown around another thing. */
const NEAR_MAX = 26;

export const keyOf = ({ file, head, text }: { file: string; head: string; text: string }): string =>
	[file, head, text].join("\n");

/** Words without the signs that make them bold or code. */
export const plainOf = (text: string): string => text.replace(/\*\*|`/g, "");

type Making = { -readonly [K in keyof Place]: Place[K] } & { memories: Memory[]; near: Place[]; names: string[] };

const KINDS = ["about", "project", "other"] as const;

/** The notes as the page has them: about himself, then his projects, the one with the most lines first, then lists. */
export const inOrder = (notes: readonly NoteView[]): NoteView[] =>
	notes.toSorted(
		(one, other) =>
			KINDS.indexOf(one.kind) - KINDS.indexOf(other.kind) ||
			(one.kind === "project" ? other.lines.length - one.lines.length : 0),
	);

/** What the notes hold; `you`: what he is called himself. */
export function worldOf(notes: readonly NoteView[], you: string): World {
	const seen = new Map<string, number>();
	/** The same line twice under one heading: each has its own key all the same. */
	const own = (key: string): string => {
		const times = seen.get(key) ?? 0;
		seen.set(key, times + 1);
		return times === 0 ? key : `${key}\n${times}`;
	};
	const memories = notes
		.flatMap((note) => note.lines.map((line) => ({ note, line })))
		.map(
			({ note, line }, at): Memory => ({
				key: own(keyOf({ file: note.file, head: line.head, text: line.text })),
				at,
				note,
				line,
				plain: plainOf(withoutOrigin(line.text)),
			}),
		);
	const places = new Map<string, Place>();
	const make = (from: Pick<Making, "kind" | "name" | "sort" | "about" | "note" | "names">): Making => {
		const slug =
			from.name
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/^-+|-+$/g, "") || "x";
		let id = slug;
		for (let more = 2; places.has(id); more++) id = `${slug}-${more}`;
		const made: Making = { id, memories: [], near: [], ...from };
		places.set(id, made);
		return made;
	};
	const ofNote = (kind: "about" | "project") => (note: NoteView) => {
		// A project of one plain word ("Personal") is a name only when a line of the lists says so.
		const names = kind === "project" && /\s|[a-z][A-Z]/.test(note.title) ? [note.title] : [];
		const made = make({ kind, name: kind === "about" ? you : note.title, sort: "", about: "", note, names });
		made.memories = memories.filter((memory) => memory.note === note);
		return made;
	};
	const self = notes.filter(({ kind }) => kind === "about").map(ofNote("about"))[0];
	const projects = notes.filter(({ kind }) => kind === "project").map(ofNote("project"));
	const things: { readonly thing: Making; readonly own: Memory }[] = [];
	const lists = memories.filter(({ note }) => note.kind === "other");
	const firsts = lists.map(({ line }) => firstName(line));
	for (const [at, memory] of lists.entries()) {
		const { name, info, rest } = entry(memory.line.text);
		if (name === "") continue;
		const also = aliases(info);
		const project = projects.find(({ name: title }) => [name, ...also].some((each) => same(each, title)));
		if (project !== undefined) {
			project.names.push(name, ...also);
			project.about = rest;
			continue;
		}
		const first = firsts[at]!;
		const names = [name, ...also];
		if (first !== "" && firsts.filter((each) => each === first).length === 1) names.push(first);
		const sort = info.split(";")[0]!.trim();
		things.push({ thing: make({ kind: "thing", name, sort, about: rest, note: undefined, names }), own: memory });
	}
	const around = new Map<string, Place[]>(projects.map(({ id }) => [id, []]));
	const free: Place[] = [];
	const inLine = new Map<Memory, Making[]>();
	for (const { thing, own } of things) {
		const mentions = matcher(thing.names);
		const others = memories.filter((memory) => memory !== own && mentions.test(memory.plain));
		others.sort((one, other) => (one.line.date < other.line.date ? 1 : -1));
		thing.memories = [own, ...others];
		for (const memory of thing.memories) inLine.set(memory, [...(inLine.get(memory) ?? []), thing]);
	}
	for (const { thing, own } of things) {
		const count = (project: Making) => thing.memories.filter(({ note }) => note === project.note).length;
		const words = `${own.plain} ${own.line.head}`;
		const home =
			projects.find(({ names }) => names.length > 0 && matcher(names).test(words)) ??
			projects.filter((project) => count(project) > 0).sort((one, other) => count(other) - count(one))[0];
		const where = projects.filter((project) => project === home || count(project) > 0);
		if (home === undefined) free.push(thing);
		else around.get(home.id)!.push(thing);
		for (const project of where) project.near.push(thing);
		const shared = new Map<Making, number>();
		for (const memory of thing.memories)
			for (const other of inLine.get(memory)!) if (other !== thing) shared.set(other, (shared.get(other) ?? 0) + 1);
		const beside = [...shared].sort(([, one], [, other]) => other - one).map(([other]) => other);
		thing.near = [...where, ...beside].slice(0, NEAR_MAX);
	}
	for (const project of projects) {
		// Its own come first, then those of other projects its lines mention.
		const own = around.get(project.id)!;
		project.near = [...own, ...project.near.filter((each) => !own.includes(each))];
	}
	if (self !== undefined) self.near = [...projects];

	const byName = new Map<string, Place>();
	for (const each of [...projects, ...things.map(({ thing }) => thing)])
		for (const name of each.names) if (!byName.has(name)) byName.set(name, each);
	const all = byName.size === 0 ? undefined : matcher([...byName.keys()], "g");
	return {
		memories,
		places,
		self,
		projects,
		around,
		free,
		named: (text) => {
			if (all === undefined) return [{ text }];
			const parts: { text: string; place?: Place }[] = [];
			let from = 0;
			for (const found of text.matchAll(all)) {
				if (found.index > from) parts.push({ text: text.slice(from, found.index) });
				parts.push({ text: found[0], place: byName.get(found[0])! });
				from = found.index + found[0].length;
			}
			if (from < text.length) parts.push({ text: text.slice(from) });
			return parts;
		},
	};
}

const same = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase();

/** `**Name** (what it is; also: other names): what is known`, in its parts. */
function entry(text: string): { readonly name: string; readonly info: string; readonly rest: string } {
	const found = /^\*\*(.+?)\*\*\s*(?:\(([^)]*)\))?\s*:?\s*([\s\S]*)$/.exec(withoutOrigin(text));
	if (found === null) return { name: "", info: "", rest: "" };
	return { name: plainOf(found[1]!), info: found[2] ?? "", rest: found[3]! };
}

/** The other names behind "also:" or "was:"; an explanation ("its app") is none. */
function aliases(info: string): string[] {
	return [...info.matchAll(/(?:also|was): ([^;]*)/g)]
		.flatMap((found) => found[1]!.split(","))
		.map((each) => plainOf(each).replace(/"/g, "").trim())
		.filter((each) => each.length > 2 && !/^(?:its|the|as) /i.test(each) && !/ (?:in|as|behind) /.test(each));
}

/** What someone is called in passing: the first of several names, under a heading for people. */
function firstName({ text, head }: LineView): string {
	const words = /people/i.test(head) ? entry(text).name.split(" ") : [];
	return words.length > 1 ? words[0]! : "";
}

/** Finds any of `names` as a word of its own, the longest first. */
function matcher(names: readonly string[], flags = ""): RegExp {
	const any = names
		.toSorted((one, other) => other.length - one.length)
		.map((name) => name.replace(/[.*+?^$()|[\]\\{}/]/g, "\\$&"))
		.join("|");
	return new RegExp(`(?<![\\w/~@.-])(?:${any})(?![\\w-])`, flags);
}
