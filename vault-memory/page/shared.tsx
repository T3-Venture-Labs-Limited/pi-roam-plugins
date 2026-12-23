// What every part of the page works with: what is remembered, what the box at the top found, and the presses that change a
// note. A press says what came of it, with Undo.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type Held, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, type RefObject, useCallback, useContext, useMemo } from "react";
import { messages } from "../messages.ts";
import type { LineView, NoteView, Outcome, OwnMemory, QuestionView } from "../own.ts";
import styles from "./memory.module.css";
import type { MemoryRoute } from "./route.ts";
import type { Memory, World } from "./world.ts";

/** What the page reads. */
export const MEMORY_READ = ["notes", "questions", "problem"] as const;
export type HeldMemory = Held<typeof OwnMemory, typeof MEMORY_READ>;

/** The address of what is open, as the page host gives it. */
export type Route = {
	readonly value: MemoryRoute;
	go(value: MemoryRoute): void;
	replace(value: MemoryRoute): void;
};

/** What the box at the top came to: the lines with its words, or those a message would get, the surest first. */
export type Marks = {
	readonly kind: "none" | "find" | "try";
	readonly words: string;
	readonly hits: ReadonlySet<string>;
	/** For a tried message: the project whose chat it would be in, and why nobody can say. */
	readonly project: string;
	readonly why: string;
};

export const NO_MARKS: Marks = { kind: "none", words: "", hits: new Set(), project: "", why: "" };

/** What the page says after a press. */
export type Said = { readonly text: string; readonly change: string; readonly stays?: boolean };

/** A line to bring into view; another `turn` asks again. */
export type Focus = { readonly key: string; readonly turn: number };

export type Shared = {
	readonly held: HeldMemory;
	readonly notes: readonly NoteView[];
	readonly world: World;
	readonly route: Route;
	readonly marks: Marks;
	readonly focus: Focus | undefined;
	focusOn(key: string): void;
	/** The line being changed. */
	readonly editing: string | undefined;
	edit(key: string | undefined): void;
	/** What he typed for it so far. */
	readonly draft: RefObject<string>;
	say(said: Said | undefined): void;
	/** Shows a line beside the block it is; nothing: no line. */
	tip(memory: Memory | undefined, beside?: Element): void;
};

export const SharedContext = createContext<Shared | undefined>(undefined);

export function useShared(): Shared {
	const shared = useContext(SharedContext);
	if (shared === undefined) throw new Error("vault-memory: outside the Memory page");
	return shared;
}

type Call = (plain: HeldMemory["plain"], ctx: Context) => Promise<Outcome>;

/** Presses that change a note; `press` answers whether it was done. */
export function usePress() {
	const { held, say } = useShared();
	const { t } = useMessages(messages);
	const { run, pending } = useAction(held);
	const press = useCallback(
		async (call: Call, done: string): Promise<boolean> => {
			const answer = await run((ctx) => call(held.plain, ctx));
			if (answer.kind === "busy") return false;
			if (answer.kind === "failed") {
				say({ text: answer.error, change: "" });
				return false;
			}
			const { kind, why, change } = answer.value;
			const text = {
				done,
				changed: t("notChanged"),
				full: t("notFull", why),
				secret: t("notSecret"),
				failed: t("notDone", why),
			}[kind];
			say({ text, change: kind === "done" ? change : "" });
			return kind === "done";
		},
		[held, run, say, t],
	);
	return { press, pending };
}

/** A line as the server knows it. */
export const lineOf = ({ note, line }: Memory) => ({ file: note.file, head: line.head, text: line.text });

/** A day as the reader writes it. */
export function useDay(): (date: string) => string {
	const { t, locale } = useMessages(messages);
	return useMemo(() => {
		const thisYear = new Date().getFullYear();
		const short = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
		const long = new Intl.DateTimeFormat(locale, {
			day: "numeric",
			month: "short",
			year: "numeric",
			timeZone: "UTC",
		});
		return (date) => {
			const at = Date.parse(date);
			if (Number.isNaN(at)) return t("undated");
			return (Number(date.slice(0, 4)) === thisYear ? short : long).format(at);
		};
	}, [locale, t]);
}

/** Today by this device's clock, as a line has it. */
export const todayHere = (): string => new Date().toLocaleDateString("sv");

const DAY_MS = 24 * 60 * 60_000;
/** Older than this a line is asked about: still true? */
export const OLD_DAYS = 30;

/** How many days ago `date` was; a line without one is older than any. */
export function ageOf(date: string): number {
	const at = Date.parse(date);
	return Number.isNaN(at) ? Number.POSITIVE_INFINITY : (Date.parse(todayHere()) - at) / DAY_MS;
}

/** How strong a line's colour is: the more recent, the stronger. */
export function strengthOf(date: string): string {
	const age = ageOf(date);
	return age < 8 ? "100%" : age < 22 ? "74%" : age < 45 ? "50%" : "30%";
}

/** The class that gives a line its colour: who said it, or that it waits for his answer. */
export function toneOf({ line }: Memory, questions: readonly QuestionView[]): string {
	return waitsFor(line, questions) >= 0 ? `${toneBy(line.by)} ${styles.waits}` : toneBy(line.by);
}

export const toneBy = (by: LineView["by"]): string => styles[by === "you" ? "you" : by === "file" ? "file" : "nobody"]!;

/** Which question is about `line`; -1: none. */
export const waitsFor = (line: LineView, questions: readonly QuestionView[]): number =>
	questions.findIndex((question) => question.line !== "" && line.text.startsWith(question.line));

/** How a block looks while the box at the top found something: found, in every chat anyway, or neither. */
export function markOf(memory: Memory, { kind, hits, project }: Marks): "hit" | "always" | "no" | undefined {
	if (kind === "none") return undefined;
	if (hits.has(memory.key)) return "hit";
	const { note, line } = memory;
	return kind === "try" && line.always && (note.kind === "about" || note.title === project) ? "always" : "no";
}
