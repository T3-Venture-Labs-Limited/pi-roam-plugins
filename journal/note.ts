// A day's note as text: what the journal reads in it, and the few changes it makes. Every change adds lines or replaces
// lines the journal wrote itself and finds back unchanged; every other line stays as it is, with its own line end.

/** The two check-ins of a day. */
export type Slot = "morning" | "evening";

/** How a promise went (`""`: nobody said yet). */
export type Kept = "" | "yes" | "partly" | "no";

/** What the journal reads in a note. */
export type Note = {
	readonly habits: readonly { readonly name: string; readonly done: boolean }[];
	/** The promise's sentence (`""`: none). */
	readonly promise: string;
	readonly kept: Kept;
	/** What got in the way, in the words of the page (`""`: nothing said). */
	readonly block: string;
	/** Whether that check-in left something in the note, by the journal or by anyone before it. */
	readonly morning: boolean;
	readonly evening: boolean;
	/** His own words: everything under Journal, Plan and Wrap up that isn't the template's. */
	readonly words: string;
	/** Whether anything was written or ticked at all. */
	readonly written: boolean;
};

const HEADS: Readonly<Record<Slot, string>> = { morning: "Morning", evening: "Evening" };
const PROMISE = "- Promise: ";
/** How a promise went, as anyone may write it. */
const KEPT = /^- Promise kept: (yes|partly|no)\b\.?(?:\s*In the way: (.*?)\.?)?\s*$/;

/** What can get in the way, in the note's words. The page offers these. */
export const REASONS = [
	"Started something easier",
	"It was too big",
	"Low energy",
	"The phone",
	"Someone else needed me",
] as const;

/** `block` where it is one of the page's own reasons, else none. */
export const reasonOf = (block: string): string => (REASONS.some((reason) => reason === block) ? block : "");

/** The line about a kept promise. */
const keptLine = (kept: string, block: string): string =>
	`- Promise kept: ${kept}.${block === "" ? "" : ` In the way: ${block}.`}`;

/** Every such line the journal writes: another one, with words of his in it, is his. */
const OWN_KEPT: ReadonlySet<string> = new Set(
	["yes", "partly", "no"].flatMap((kept) => ["", ...REASONS].map((block) => keptLine(kept, block))),
);
/** Obsidian's Tasks plugin adds the day after a ticked one: no part of its name. */
const HABIT = /^- \[([ xX])\] (.+?)(?:\s+✅ \d{4}-\d{2}-\d{2})?$/;

type Line = { readonly text: string; readonly end: string };
type Head = { readonly at: number; readonly level: number; readonly title: string };

const linesOf = (text: string): Line[] =>
	(text.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((raw) => {
		const end = /\r?\n$/.exec(raw)?.[0] ?? "";
		return { text: raw.slice(0, raw.length - end.length), end };
	});

const joined = (lines: readonly Line[]): string => lines.map(({ text, end }) => text + end).join("");
const isBlank = ({ text }: Line): boolean => text.trim() === "";

const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;

/** The last line of the code block that starts at `at`; `undefined`: none does. One without an end is no block here. */
function fenceEnd(lines: readonly Line[], at: number): number | undefined {
	const mark = FENCE.exec(lines[at]!.text)?.[1];
	if (mark === undefined) return undefined;
	const end = lines.findIndex(
		({ text }, index) => index > at && FENCE.exec(text)?.[1]?.startsWith(mark) === true && /^[\s`~]*$/.test(text),
	);
	return end < 0 ? undefined : end;
}

/** The headings outside code blocks and the note's properties. */
function headsOf(lines: readonly Line[]): Head[] {
	const heads: Head[] = [];
	let start = 0;
	if (lines[0]?.text.replace("\uFEFF", "") === "---") {
		const end = lines.findIndex(({ text }, at) => at > 0 && text === "---");
		if (end > 0) start = end + 1;
	}
	for (let at = start; at < lines.length; at++) {
		const { text } = lines[at]!;
		const end = fenceEnd(lines, at);
		if (end !== undefined) {
			at = end;
			continue;
		}
		const found = /^(#{1,6})\s+(.*?)\s*$/.exec(text);
		if (found !== null) heads.push({ at, level: found[1]!.length, title: found[2]! });
	}
	return heads;
}

/** Where the part of `head` ends: the next heading of its level or above. */
const endOf = (head: Head, heads: readonly Head[], lines: readonly Line[]): number =>
	heads.find(({ at, level }) => at > head.at && level <= head.level)?.at ?? lines.length;

type Part = { readonly head: Head; readonly from: number; readonly to: number };

function partOf(lines: readonly Line[], is: (head: Head) => boolean): Part | undefined {
	const heads = headsOf(lines);
	const head = heads.find(is);
	return head === undefined ? undefined : { head, from: head.at + 1, to: endOf(head, heads, lines) };
}

/** The part of `slot`: under Journal, or anywhere in a note without that heading. */
function slotPart(lines: readonly Line[], slot: Slot): Part | undefined {
	const journal = partOf(lines, ({ level, title }) => level === 2 && title === "Journal");
	return partOf(
		lines,
		({ at, level, title }) =>
			level === 3 && title === HEADS[slot] && (journal === undefined || (at >= journal.from && at < journal.to)),
	);
}
const habitsPart = (lines: readonly Line[]): Part | undefined =>
	partOf(lines, ({ title }) => /\bhabits\b/i.test(title));

const inside = (lines: readonly Line[], part: Part | undefined): readonly Line[] =>
	part === undefined ? [] : lines.slice(part.from, part.to);

/** Reads note `text`; `template`: what a new note starts with, so its own lines don't count as his. */
export function readNote(text: string, template = ""): Note {
	const lines = linesOf(text);
	const own = new Set(linesOf(template).map((line) => line.text.trim()));
	const habits = inside(lines, habitsPart(lines)).flatMap((line) => {
		const found = HABIT.exec(line.text.trimEnd());
		return found === null ? [] : [{ name: found[2]!.trim(), done: found[1] !== " " }];
	});
	const said = (part: Part | undefined) =>
		inside(lines, part).filter((line) => !isBlank(line) && !own.has(line.text.trim()) && line.text.trim() !== "-");
	const evening = said(slotPart(lines, "evening"));
	const kept = evening.map((line) => KEPT.exec(line.text.trimEnd())).find((found) => found !== null);
	const promise = inside(lines, slotPart(lines, "morning")).findLast((line) => line.text.startsWith(PROMISE));
	const words = ["Journal", "Plan", "Wrap up"]
		.flatMap((title) => said(partOf(lines, (head) => head.level === 2 && head.title === title)))
		.map((line) => line.text)
		.join("\n");
	return {
		habits,
		promise: promise === undefined ? "" : promise.text.slice(PROMISE.length).trim(),
		kept: (kept?.[1] ?? "") as Kept,
		block: kept?.[2] ?? "",
		morning: said(slotPart(lines, "morning")).length > 0,
		// The answer about the promise alone may come from the next morning, or from the Board.
		evening: evening.some((line) => !KEPT.test(line.text.trimEnd())),
		words,
		written: words.trim() !== "" || habits.some(({ done }) => done),
	};
}

/** The line end most of the note uses. */
const endIn = (lines: readonly Line[]): string =>
	lines.filter(({ end }) => end === "\r\n").length * 2 > lines.length ? "\r\n" : "\n";

const made = (texts: readonly string[], end: string): Line[] => texts.map((text) => ({ text, end }));

/** `lines` with `texts` put in at `at`, as a block with an empty line around it where text stands next to it. */
function withBlock(lines: readonly Line[], at: number, texts: readonly string[]): string {
	const end = endIn(lines);
	const before = lines.slice(0, at);
	// A last line without its line end gets one: only the end of the file has such a line.
	const last = before.at(-1);
	if (last !== undefined && last.end === "") before[before.length - 1] = { text: last.text, end };
	const after = lines.slice(at);
	return joined([
		...before,
		...(last === undefined || isBlank(last) ? [] : made([""], end)),
		...made(texts, end),
		...(after[0] === undefined || isBlank(after[0]) ? [] : made([""], end)),
		...after,
	]);
}

/** Where a part's text ends, without the empty lines after it. */
function textEnd(lines: readonly Line[], { from, to }: Part): number {
	let at = to;
	while (at > from && isBlank(lines[at - 1]!)) at--;
	return at;
}

/** Whether `line` is one of a list: lines of a list stand together, without an empty line between. */
const inList = (line: Line | undefined): boolean => line !== undefined && /^(\s*[-*] |\s{2,}\S)/.test(line.text);

/** Where `block` stands in `part`, unchanged (-1: nowhere). */
const blockAt = (lines: readonly Line[], { from, to }: Part, block: readonly string[]): number =>
	block.length === 0
		? -1
		: lines.findIndex(
				(_line, at) =>
					at >= from && at + block.length <= to && block.every((each, next) => lines[at + next]!.text === each),
			);

/**
 * Note `text` with `block` (lines of a list) under the heading of `slot`. `before`: blocks the journal wrote there
 * earlier; the first found back unchanged is replaced, else all stay and the new one comes after them. A block that is
 * there already isn't added again.
 */
export function withEntry(text: string, slot: Slot, block: readonly string[], before: readonly string[] = []): string {
	const lines = linesOf(text);
	const end = endIn(lines);
	const part = slotPart(lines, slot);
	if (part !== undefined) {
		// The longest first: a shorter entry of his may be a part of the one it takes the place of.
		for (const each of before.toSorted((a, b) => b.length - a.length)) {
			const old = each === "" ? [] : each.split("\n");
			const found = blockAt(lines, part, old);
			if (found < 0) continue;
			const last = lines[found + old.length - 1]!.end;
			const now = made(block, end);
			// The note's last line keeps having no line end, if it had none.
			if (now.length > 0) now[now.length - 1] = { text: now.at(-1)!.text, end: last };
			return joined([...lines.slice(0, found), ...now, ...lines.slice(found + old.length)]);
		}
		if (block.length === 0 || blockAt(lines, part, block) >= 0) return text;
		const at = textEnd(lines, part);
		if (at > part.from && inList(lines[at - 1])) {
			const above = lines.slice(0, at);
			above[at - 1] = { text: above[at - 1]!.text, end: above[at - 1]!.end || end };
			return joined([...above, ...made(block, end), ...lines.slice(at)]);
		}
		return withBlock(lines, at, block);
	}
	if (block.length === 0) return text;
	const whole = [`### ${HEADS[slot]}`, "", ...block];
	const journal = partOf(lines, ({ level, title }) => level === 2 && title === "Journal");
	if (journal === undefined) return withBlock(lines, lines.length, ["## Journal", "", ...whole]);
	return withBlock(lines, textEnd(lines, journal), whole);
}

/** Note `text` with habit `name` ticked or not; a habit it doesn't have is added to its habits. */
export function withHabit(text: string, name: string, done: boolean): string {
	const lines = linesOf(text);
	const mark = `- [${done ? "x" : " "}] `;
	const part = habitsPart(lines);
	if (part === undefined) return done ? withBlock(lines, lines.length, ["## Habits", "", `${mark}${name}`]) : text;
	const at = lines.findIndex(
		(line, index) => index >= part.from && index < part.to && HABIT.exec(line.text.trimEnd())?.[2]?.trim() === name,
	);
	if (at >= 0) {
		const line = lines[at]!;
		if ((HABIT.exec(line.text.trimEnd())![1] !== " ") === done) return text;
		return joined([
			...lines.slice(0, at),
			{ text: mark + line.text.slice(mark.length), end: line.end },
			...lines.slice(at + 1),
		]);
	}
	if (!done) return text;
	const above = lines.slice(0, textEnd(lines, part));
	const last = above.at(-1);
	if (last !== undefined && last.end === "") above[above.length - 1] = { text: last.text, end: endIn(lines) };
	return joined([...above, ...made([`${mark}${name}`], endIn(lines)), ...lines.slice(above.length)]);
}

/** Note `text` with how its promise went. An earlier answer is replaced, unless he put words of his own in it. */
export function withKept(text: string, kept: Exclude<Kept, "">, block: string): string {
	const line = keptLine(kept, reasonOf(block));
	const lines = linesOf(text);
	const part = slotPart(lines, "evening");
	if (part === undefined) return withEntry(text, "evening", [line]);
	const at = lines.findIndex(
		(each, index) => index >= part.from && index < part.to && OWN_KEPT.has(each.text.trimEnd()),
	);
	if (at >= 0) return joined([...lines.slice(0, at), { text: line, end: lines[at]!.end }, ...lines.slice(at + 1)]);
	let first = part.from;
	while (first < part.to && isBlank(lines[first]!)) first++;
	// First of all: what he writes that evening comes after it.
	if (first < part.to && inList(lines[first]))
		return joined([...lines.slice(0, first), ...made([line], endIn(lines)), ...lines.slice(first)]);
	return withBlock(lines, first === part.to ? textEnd(lines, part) : first, [line]);
}

/** Text on one line, without a dot at its end. */
export const oneLine = (text: string): string =>
	text
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[.\s]+$/, "");

/** Text as an item of a list: its further lines belong to the item. */
export function listItem(text: string): string[] {
	const [first = "", ...rest] = text
		.trim()
		.split(/\r?\n/)
		.map((line) => line.trimEnd());
	return [`- ${first}`, ...rest.map((line) => (line === "" ? "" : `  ${line}`))].map((line) =>
		// Marks of a code block would swallow what comes after them in the note.
		line.replace(/^(\s*(?:- )?)(?=```|~~~)/, "$1\\"),
	);
}

/** The promise's sentence from what he filled in. */
export function promiseOf(when: string, what: string): string {
	const cue = oneLine(when);
	return cue === "" ? `I will ${oneLine(what)}.` : `When ${cue}, I will ${oneLine(what)}.`;
}

/** The promise as a line of the note. */
export const promiseLine = (promise: string): string => `${PROMISE}${promise}`;
