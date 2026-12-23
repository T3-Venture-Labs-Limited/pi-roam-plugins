// The memory on the server: the notes, Jev and the index of documents, together. It checks no caller: `agent-server.ts`
// decides who may ask.

import { join, relative } from "node:path";
import { lookUp } from "./documents.ts";
import { homeDir, notesDir, vaultDir } from "./env.ts";
import { fullPath, noteFor, within } from "./folders.ts";
import type { Indexer } from "./indexer.ts";
import { Jev, JevError } from "./jev.ts";
import { Links } from "./links.ts";
import { masked, worthLooking } from "./masking.ts";
import { type Note, NotesReader } from "./notes.ts";
import type { Looked, Told } from "./own.ts";
import { candidates, kept, PICK_MS, pick, type Said, scored } from "./picking.ts";
import { touches } from "./remembering.ts";

/** How long a lookup of documents may take. */
const LOOK_MS = 20_000;
/** How long trying a message on the page may take: longer than a chat waits, as he waits for this alone. */
const TRY_MS = 8_000;

export class Vault {
	readonly #reader = new NotesReader();
	readonly #indexer: Indexer;
	readonly #jev = new Jev();
	readonly #links: Links;

	constructor(indexer: Indexer) {
		this.#indexer = indexer;
		this.#links = new Links((paths, ms) => indexer.led(paths, ms));
	}

	/**
	 * What a chat that works in `folders` (the closest first) is told: the notes, and the lines it `had` with those that
	 * `said` needs. Without an answer from Jev it keeps the lines it had.
	 */
	async tell(
		{ folders, said, had }: { folders: readonly string[]; said: Said | null; had: readonly string[] },
		signal?: AbortSignal,
	): Promise<Told> {
		const { notes, problem } = await this.#reader.read(notesDir());
		if (problem !== "") return { notes: "", lines: [] };
		void this.#follow(notes);
		const project = await noteFor(folders, notes, homeDir(), this.#links.of);
		const from = candidates(notes, project);
		let picked: readonly string[] = [];
		if (said !== null && worthLooking(said.text) && !this.#jev.paused) {
			const left = from.filter((line) => !had.includes(line));
			const late = AbortSignal.timeout(PICK_MS);
			try {
				picked = await pick(this.#jev, said, left, signal === undefined ? late : AbortSignal.any([late, signal]));
			} catch (error) {
				signal?.throwIfAborted();
				if (!(error instanceof JevError)) throw error;
			}
		}
		return { notes: toldText(notes, project), lines: kept(had, from, picked) };
	}

	/**
	 * The lines a chat of project `title` (`""`: none) would get for `text` beyond those it always has, as `shownAs` writes
	 * them; the reason in words when nobody can say.
	 */
	async would(
		{ text, title }: { readonly text: string; readonly title: string },
		signal?: AbortSignal,
	): Promise<{ readonly lines: readonly string[]; readonly why: string }> {
		const { notes, problem } = await this.#reader.read(notesDir());
		if (problem !== "") return { lines: [], why: problem };
		if (!worthLooking(text)) return { lines: [], why: "" };
		const project = notes.find((note) => note.kind === "project" && note.title === title);
		const late = AbortSignal.timeout(TRY_MS);
		try {
			const limit = signal === undefined ? late : AbortSignal.any([late, signal]);
			return {
				lines: await pick(this.#jev, { text, before: "" }, candidates(notes, project), limit),
				why: "",
			};
		} catch (error) {
			signal?.throwIfAborted();
			if (error instanceof JevError) return { lines: [], why: error.message };
			return { lines: [], why: "Jev took too long." };
		}
	}

	/** How sure Jev is that `text` touches each of `lines` (`remembering.ts`); `undefined`: nobody can say now. */
	async touching(text: string, lines: readonly string[], signal?: AbortSignal): Promise<number[] | undefined> {
		const late = AbortSignal.timeout(TRY_MS);
		try {
			const limit = signal === undefined ? late : AbortSignal.any([late, signal]);
			return await scored(this.#jev, { new_statement: masked(text) }, lines, touches, limit);
		} catch (error) {
			signal?.throwIfAborted();
			if (error instanceof JevError) return undefined;
			throw error;
		}
	}

	/** Looks `question` up in the vault and the folders of the project at hand, and of the one named `other`. */
	async look(
		{ folders, question, other }: { folders: readonly string[]; question: string; other: string | undefined },
		signal?: AbortSignal,
	): Promise<Looked> {
		const { notes, problem } = await this.#reader.read(notesDir());
		if (problem !== "") return { kind: "failed", why: problem };
		const home = homeDir();
		const projects = notes.filter(({ kind }) => kind === "project");
		const here = await noteFor(folders, notes, home, this.#links.of);
		const named =
			other === undefined
				? undefined
				: projects.find(({ title }) => title.toLowerCase() === other.trim().toLowerCase());
		if (other !== undefined && named === undefined)
			return {
				kind: "failed",
				why: `There is no note of a project "${other}". There are: ${projects.map(({ title }) => title).join(", ")}.`,
			};
		await this.#follow(notes);
		const wanted = [...new Set([here, named])].flatMap((note) => note?.folders ?? []);
		const places = [vaultDir(), ...wanted.map((folder) => fullPath(folder, home))];
		const searched = [...new Set(places)].map((path) => short(path, home));
		if (this.#indexer.state.documents === 0)
			return { kind: "failed", why: "The documents are being read for the first time. Try again in a minute." };
		const late = AbortSignal.timeout(LOOK_MS);
		try {
			const found = await lookUp(
				this.#indexer,
				this.#jev,
				question,
				[...new Set(await this.#links.of(places))],
				signal === undefined ? late : AbortSignal.any([late, signal]),
			);
			if (found.length === 0) return { kind: "nothing", searched };
			return {
				kind: "found",
				searched,
				passages: found.map((each) => ({
					file: short(each.path, home),
					line: each.first,
					heading: each.head,
					text: each.body,
					date: each.date,
					dateKnownFrom: each.known,
					older: each.older,
				})),
			};
		} catch (error) {
			signal?.throwIfAborted();
			return {
				kind: "failed",
				why: error instanceof Error ? error.message : "The documents can't be searched now.",
			};
		}
	}

	/** The name of the note of a chat that works in `folders`; `""`: none. */
	async project(folders: readonly string[]): Promise<string> {
		const { notes } = await this.#reader.read(notesDir());
		return (await noteFor(folders, notes, homeDir(), this.#links.of))?.title ?? "";
	}

	/** Reads the notes once, so the index knows its folders before the first message. */
	async begin(): Promise<void> {
		const { notes } = await this.#reader.read(notesDir());
		if (notes.length > 0) void this.#follow(notes);
	}

	/** Tells the index which folders the notes name now. */
	async #follow(notes: readonly Note[]): Promise<void> {
		const home = homeDir();
		const full = (folders: readonly string[]) => folders.map((folder) => fullPath(folder, home));
		const roots = await this.#links.of([vaultDir(), ...full(notes.flatMap(({ folders }) => folders))]);
		const skip = await this.#links.of(full(notes.flatMap(({ retired }) => retired)));
		this.#indexer.read([...new Set(roots)], [...new Set(skip)]);
	}
}

/** A path as he writes it. */
const short = (path: string, home: string): string => (within(path, home) ? join("~", relative(home, path)) : path);

/** The notes' text for a chat: `About me`, and the "Always" part of its project's note. */
function toldText(notes: readonly Note[], project: Note | undefined): string {
	const about = notes.find(({ kind }) => kind === "about");
	return [about?.told, project === undefined ? undefined : `# Project: ${project.title}\n${project.told}`]
		.filter((text) => text !== undefined && text !== "")
		.join("\n\n");
}
