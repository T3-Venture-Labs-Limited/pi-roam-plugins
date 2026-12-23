// The journal as it is now, on the server (`Keeper`): his notes read from the vault and followed there, the clock, and what
// the day offers, put together for the page; and every change he makes, into the notes first. One object for the Pi's
// life. It checks no caller: `own.ts`'s objects admit them.

import { type FSWatcher, watch } from "node:fs";
import {
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	type EpochMs,
	type FacetHost,
	int,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	reportError,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { boardOf, type DayNote, promisesOf } from "./board.ts";
import { journalDir, now, timeZone } from "./env.ts";
import { changeDay, listDays, markOf, readDay, readTemplate } from "./files.ts";
import { eveningOnes, type Library, NO_LIBRARY, nextOf, readLibrary } from "./library.ts";
import {
	type Kept,
	listItem,
	type Note,
	oneLine,
	promiseLine,
	promiseOf,
	readNote,
	type Slot,
	withEntry,
	withHabit,
	withKept,
} from "./note.ts";
import { Board, hasTyped, type Outcome, Slot as SlotShape, Today, Typed, TypedOutcome } from "./own.ts";
import { journalPlugin } from "./plugin.ts";
import { type DayRow, JournalStore, NO_ANSWER, newSlot, type SlotRow } from "./store.ts";
import { dayAfter, dayOf, dueAt, isSunday, isWeekend, slotOf } from "./when.ts";

/** How many days of notes are read: what the patterns count. */
const NOTES_DAYS = 120;
/** How long a story stays away after it was offered. */
const STORY_DAYS = 60;
const EXERCISE_DAYS = 7;
/** How far back a promise is asked about. */
const OPEN_DAYS = 3;
/** How long an unfinished check-in is offered. */
const UNFINISHED_DAYS = 7;
/** How long what he typed and what was answered stays beside the notes. */
const FORGET_DAYS = 14;
/** How long after a change in the folder it is read: saving a note is often several changes. */
const SETTLE_MS = 150;

const At = { day: str(), slot: SlotShape };

/** The journal as it is now (see the file's head). */
export const Keeper = journalPlugin.local("keeper", {
	version: 1,
	params: {},
	members: {
		today: Today,
		before: union([Today, nul()]),
		board: Board,
		due: oneOf("", "morning", "evening"),
		/** Why the lists can't be read as they are (`""`: they can). */
		lists: str(),
		/** Looks at the clock and the folder; `remind`: a check-in's time has just come and he is to be told. */
		look: method(obj({}), obj({ remind: oneOf("", "morning", "evening") })),
		habit: method(obj({ day: str(), name: str(), done: bool() }), obj({ why: str() })),
		kept: method(obj({ day: str(), kept: oneOf("yes", "partly", "no"), block: str() }), obj({ why: str() })),
		typed: method(obj({ ...At, typed: Typed, from: int() }), TypedOutcome),
		finish: method(obj({ ...At, typed: Typed, from: int() }), TypedOutcome),
		another: method(obj({ never: bool() })),
		keepAnswer: method(obj(At), obj({ why: str() })),
	},
});

/** What the clock and the vault say. */
type World = {
	readonly day: string;
	readonly slot: Slot;
	readonly notes: readonly DayNote[];
	/** The habits of the template, or of his newest note. */
	readonly habits: readonly string[];
	readonly library: Library;
	readonly problem: string;
};

const EMPTY: World = { day: "", slot: "morning", notes: [], habits: [], library: NO_LIBRARY, problem: "" };
const NO_NOTE: Note = readNote("");

/** The habits of `today`'s note, else those of the template or of the newest note. */
const habitsOf = (template: Note, notes: readonly DayNote[]): readonly string[] =>
	(template.habits.length > 0 ? template : (notes.at(-1)?.note ?? NO_NOTE)).habits.map(({ name }) => name);

/** The note of `day`. */
const noteOf = ({ notes }: World, day: string): Note => notes.find((each) => each.day === day)?.note ?? NO_NOTE;

const slotRow = (slots: readonly SlotRow[], day: string, slot: Slot): SlotRow =>
	slots.find((each) => each.day === day && each.slot === slot) ?? newSlot(day, slot);

/** Whether check-in `slot` of `day` is done. */
const isDone = (world: World, slots: readonly SlotRow[], day: string, slot: Slot): boolean =>
	noteOf(world, day)[slot] || slotRow(slots, day, slot).finished;

/** The question the evening's line answers. */
const promised = (day: string, { promise, kept, block }: Note) => ({ day, text: promise, kept, block });

/** The day at hand for the page. */
function todayOf(world: World, days: readonly DayRow[], slots: readonly SlotRow[], times: Today["times"]): Today {
	const { day, slot, library, habits, problem } = world;
	const note = noteOf(world, day);
	const row = days.find((each) => each.day === day);
	const story = library.stories.find(({ id }) => id === row?.story);
	const exercise = library.exercises.find(({ id }) => id === row?.exercise);
	const plan = row?.plan ?? null;
	const from = day === "" ? "" : dayAfter(day, -OPEN_DAYS);
	const open = promisesOf(world.notes).find((each) => each.day < day && each.day >= from && each.kept === "");
	const said = slots.find(
		(each) => each.day < day && each.day >= from && each.answer.state === "ready" && !each.answer.seen,
	);
	const state = (which: Slot) => {
		const { typed, version, answer } = slotRow(slots, day, which);
		return { done: isDone(world, slots, day, which), typed, version, answer };
	};
	return {
		day,
		slot,
		weekend: day !== "" && isWeekend(day),
		habits:
			note.habits.length > 0
				? note.habits.map((each) => ({ ...each }))
				: habits.map((name) => ({ name, done: false })),
		promise: promised(day, note),
		open: open ?? null,
		morning: state("morning"),
		evening: state("evening"),
		opening: plan?.opening ?? "",
		story:
			story === undefined
				? null
				: { id: story.id, title: story.title, source: story.source, link: story.link, text: story.text },
		why: plan?.why ?? "",
		question: plan?.question ?? story?.question ?? "",
		exercise:
			exercise === undefined
				? null
				: {
						id: exercise.id,
						title: exercise.title,
						source: exercise.source,
						link: exercise.link,
						text: exercise.text,
						minutes: exercise.minutes,
					},
		look: day !== "" && isSunday(day) ? (row?.look ?? "") : "",
		said: said === undefined ? null : { day: said.day, slot: said.slot, text: said.answer.text },
		problem,
		times,
	};
}

/** Whether he began this check-in and left it: something is typed that isn't in the note. */
const isUnfinished = ({ typed, passed }: SlotRow): boolean =>
	typed !== null && typed.step !== "done" && !passed && hasTyped(typed);

/** The lines a finished check-in leaves in the note. */
export function entryOf(slot: Slot, typed: Typed, today: Pick<Today, "story" | "question" | "exercise">): string[] {
	const lines: string[] = [];
	if (slot === "morning") {
		const arrived = [
			...(typed.body === "" ? [] : [`Body: ${typed.body.toLowerCase()}.`]),
			...(typed.mind === "" ? [] : [`Head: ${typed.mind.toLowerCase()}.`]),
		];
		if (arrived.length > 0) lines.push(`- ${arrived.join(" ")}`);
		if (typed.answer.trim() !== "") {
			if (today.story !== null) lines.push(`- Story: ${today.story.title} (${today.story.source})`);
			const [first = "", ...rest] = listItem(typed.answer);
			lines.push(`- ${oneLine(today.question)}`, `  ${first.slice(2)}`, ...rest);
		}
		if (typed.what.trim() !== "") lines.push(promiseLine(promiseOf(typed.when, typed.what)));
		return lines;
	}
	if (typed.line.trim() !== "") lines.push(...listItem(typed.line));
	if (typed.exercise && today.exercise !== null) lines.push(`- Exercise: ${today.exercise.title}.`);
	return lines;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Serves `Keeper` on `host`. */
export function serveKeeper(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Keeper, (_params, self) => {
		const store = self.get(JournalStore, {});
		const runtime = self.registry(ServerRuntime);
		const world = self.writable<World>(EMPTY);
		/** When the clock was last looked at: a reminder's time comes without anything else changing. */
		const looked = self.writable(0);
		/** The notes as read, by day, with what told their state then. */
		const read = new Map<string, { readonly mark: string; readonly note: Note }>();
		let template: { readonly text: string; readonly note: Note } | undefined;
		let watcher: FSWatcher | undefined;
		let reading: Promise<void> | undefined;
		let again = false;
		/** The day on which old words were last forgotten. */
		let forgot = "";

		/** One change of a day's check-ins after the other: two pages, or two presses, never cross. */
		const queues = new Map<string, Promise<unknown>>();
		const inTurn = <T>(day: string, fn: () => Promise<T>): Promise<T> => {
			const next = (queues.get(day) ?? Promise.resolve()).catch(() => undefined).then(fn);
			queues.set(day, next);
			void next
				.catch(() => undefined)
				.finally(() => {
					if (queues.get(day) === next) queues.delete(day);
				});
			return next;
		};

		const lookNow = async (): Promise<void> => {
			const at = now();
			const zone = timeZone();
			const day = dayOf(at, zone);
			const clock = { day, slot: slotOf(at, zone) };
			looked.set(at);
			try {
				const text = await readTemplate();
				if (template?.text !== text) {
					template = { text, note: readNote(text) };
					read.clear();
				}
				const from = dayAfter(day, -NOTES_DAYS);
				const there = (await listDays()).filter((each) => each >= from);
				for (const known of [...read.keys()]) if (!there.includes(known)) read.delete(known);
				for (const each of there) {
					const mark = await markOf(each);
					if (read.get(each)?.mark === mark) continue;
					const note = await readDay(each).catch((error: unknown) => {
						// One that can't be read doesn't hide the others.
						reportError(`journal: the note of ${each}`, error, BACKGROUND_CONTEXT);
						return undefined;
					});
					if (note === undefined) read.delete(each);
					else read.set(each, { mark, note: readNote(note, text) });
				}
				const notes = there.flatMap((each) => {
					const known = read.get(each);
					return known === undefined ? [] : [{ day: each, note: known.note }];
				});
				const next: World = {
					...clock,
					notes,
					habits: habitsOf(template.note, notes),
					library: await readLibrary(journalDir()),
					problem: "",
				};
				if (!sameJson(next, world.value)) world.set(next);
			} catch (error) {
				const why = error instanceof Error ? error.message : String(error);
				const next: World = { ...world.value, ...clock, problem: why.slice(0, 300) };
				if (!sameJson(next, world.value)) world.set(next);
			}
			follow();
		};
		/** Reads clock and folder; asked for while it reads, it reads once more after. */
		const look = (): Promise<void> => {
			if (reading !== undefined) {
				again = true;
				return reading;
			}
			reading = (async () => {
				do {
					again = false;
					await lookNow();
				} while (again);
			})().finally(() => {
				reading = undefined;
			});
			return reading;
		};
		let soon: ReturnType<typeof setTimeout> | undefined;
		/** Follows the folder; the clock's look is the net below it. */
		const follow = (): void => {
			if (watcher !== undefined || stopped) return;
			try {
				watcher = watch(journalDir(), () => {
					clearTimeout(soon);
					soon = setTimeout(() => {
						void look().then(offerToday, (error: unknown) =>
							reportError("journal: reading the notes", error, BACKGROUND_CONTEXT),
						);
					}, SETTLE_MS);
				});
				watcher.on("error", () => {
					watcher?.close();
					watcher = undefined;
				});
			} catch {
				// No folder there: the page says so, and the next look tries again.
			}
		};
		let stopped = false;
		self.open(
			async () => undefined,
			() => {
				stopped = true;
				clearTimeout(soon);
				watcher?.close();
			},
		);

		const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			runtime.value.host.root(fn, BACKGROUND_CONTEXT);
		/** What a day offers without the guide: the story and exercise offered longest ago. */
		const offerOf = (day: string, barred: readonly string[] = []): DayRow => {
			const { stories, exercises } = world.value.library;
			const before = store.days.value.filter((each) => each.day < day);
			const never = [...store.never.value, ...barred];
			const story = nextOf(stories, {
				offered: before.flatMap((each) => [each.story, ...each.shown].map((id) => ({ id, day: each.day }))),
				from: dayAfter(day, -STORY_DAYS),
				never,
			});
			const exercise = nextOf(eveningOnes(exercises), {
				offered: before.map((each) => ({ id: each.exercise, day: each.day })),
				from: dayAfter(day, -EXERCISE_DAYS),
				never: [],
			});
			return { day, story: story?.id ?? "", exercise: exercise?.id ?? "", plan: null, look: "", shown: [] };
		};
		/** Gives today a story and an exercise when it has none, or one that left the list. */
		const offerToday = async (): Promise<void> => {
			const { day, library } = world.value;
			if (day === "") return;
			const row = store.days.value.find((each) => each.day === day);
			const has = (list: readonly { readonly id: string }[], id: string | undefined) =>
				list.length === 0 || list.some((each) => each.id === id);
			if (row !== undefined && has(library.stories, row.story) && has(library.exercises, row.exercise)) return;
			if (library.stories.length === 0 && library.exercises.length === 0) return;
			const offer = offerOf(day);
			const keep =
				row !== undefined && has(library.stories, row.story)
					? { story: row.story, plan: row.plan, look: row.look, shown: row.shown }
					: {};
			await asServer((root) => store.offer({ ...offer, ...keep }, root));
		};

		/** Changes the note of `day` and reads it back, so the page shows what is in the file. */
		const changing = async (day: string, change: (text: string) => string): Promise<{ why: string }> => {
			if (!DAY.test(day)) return { why: "That is no day." };
			try {
				await changeDay(day, change);
			} catch (error) {
				return { why: (error instanceof Error ? error.message : String(error)).slice(0, 300) };
			}
			await look();
			return { why: "" };
		};

		const today = self.derive(
			[world, store.days, store.slots, store.settings] as const,
			([known, days, slots, { times }]) => todayOf(known, days, slots, times),
		);
		return {
			today,
			before: self.derive(
				[world, store.days, store.slots, store.settings] as const,
				([known, days, slots, { times }]) => {
					if (known.day === "") return null;
					const from = dayAfter(known.day, -UNFINISHED_DAYS);
					const row = slots.find((each) => each.day < known.day && each.day >= from && isUnfinished(each));
					return row === undefined
						? null
						: todayOf({ ...known, day: row.day, slot: row.slot }, days, slots, times);
				},
			),
			board: self.derive([world], ([{ notes, habits, day }]) =>
				boardOf(notes, habits, day === "" ? dayOf(now(), timeZone()) : day),
			),
			due: self.derive([world, store.slots, store.settings, looked] as const, ([known, slots, { times }, at]) => {
				if (known.day === "" || known.problem !== "") return "";
				const done = {
					morning: isDone(known, slots, known.day, "morning"),
					evening: isDone(known, slots, known.day, "evening"),
				};
				return dueAt({ day: known.day, times, done }, at, timeZone()).slot;
			}),
			lists: self.derive([world], ([{ library }]) => library.problem),
			look: async () => {
				await look();
				await offerToday();
				const { day, problem } = world.value;
				if (day !== "" && forgot !== day) {
					await asServer((root) => store.forget({ day: dayAfter(day, -FORGET_DAYS) }, root));
					forgot = day;
				}
				if (problem !== "") return { remind: "" };
				const slots = store.slots.value;
				const done = {
					morning: isDone(world.value, slots, day, "morning"),
					evening: isDone(world.value, slots, day, "evening"),
				};
				const { slot, soon: early } = dueAt({ day, times: store.settings.value.times, done }, now(), timeZone());
				if (slot === "" || slotRow(slots, day, slot).reminded) return { remind: "" };
				// Told once, also when showing it fails.
				await asServer((root) => store.slot({ day, slot, reminded: true }, root));
				return { remind: early && store.settings.value.remind ? slot : "" };
			},
			habit: ({ day, name, done }) => changing(day, (text) => withHabit(text, name, done)),
			kept: ({ day, kept, block }) => changing(day, (text) => withKept(text, kept as Exclude<Kept, "">, block)),
			typed: ({ day, slot, typed, from }) =>
				inTurn(day, () =>
					asServer(async (root) => {
						const row = await store.one({ day, slot }, root);
						if (row.version !== from)
							return { kind: "changed" as const, why: "", version: row.version, typed: row.typed };
						const version = from + 1;
						await store.slot({ day, slot, typed, version, passed: false }, root);
						return { kind: "done" as const, why: "", version, typed };
					}),
				),
			finish: ({ day, slot, typed, from }) =>
				inTurn(day, () =>
					asServer(async (root) => {
						const row = await store.one({ day, slot }, root);
						if (row.version !== from)
							return { kind: "changed" as const, why: "", version: row.version, typed: row.typed };
						// Finished after midnight, or the next morning: that day's own story and question.
						const lines = entryOf(
							slot,
							typed,
							todayOf({ ...world.value, day }, store.days.value, [], today.value.times),
						);
						const block = lines.join("\n");
						// Known before it is written: a stop in between leaves no entry nobody knows of.
						await store.slot({ day, slot, blocks: [...new Set([block, ...row.blocks])] }, root);
						const { why } = await changing(day, (text) => withEntry(text, slot, lines, row.blocks));
						if (why !== "") return { kind: "failed" as const, why, version: from, typed: row.typed };
						// Something of his own to answer: a few taps get none.
						const wanted = store.settings.value.guide && `${typed.answer} ${typed.line}`.trim() !== "";
						const same = row.finished && row.blocks[0] === block && row.answer.state === "ready";
						const version = from + 1;
						await store.slot(
							{
								day,
								slot,
								typed,
								version,
								finished: true,
								passed: false,
								blocks: [block],
								...(same ? {} : { answer: wanted ? { ...NO_ANSWER, state: "writing" as const } : NO_ANSWER }),
							},
							root,
						);
						return { kind: "done" as const, why: "", version, typed };
					}),
				),
			another: async ({ never }) => {
				const { day } = world.value;
				const row = store.days.value.find((each) => each.day === day);
				if (row === undefined || row.story === "") return null;
				await asServer(async (root) => {
					if (never) await store.refuse({ story: row.story, now: now() as EpochMs }, root);
					const shown = [...new Set([...row.shown, row.story])];
					// All were passed over: round again.
					const story = offerOf(day, shown).story || offerOf(day, [row.story]).story;
					// With the only story left, it stays.
					if (story !== "") await store.offer({ ...row, story, plan: null, shown }, root);
				});
				return null;
			},
			keepAnswer: ({ day, slot }) =>
				inTurn(day, () =>
					asServer(async (root) => {
						const { answer } = await store.one({ day, slot }, root);
						if (answer.state !== "ready" || answer.kept) return { why: "" };
						const words = answer.text.replace(/\s+/g, " ").trim();
						const line = `- From the journal, not my words: ${words}`;
						const { why } = await changing(day, (text) => withEntry(text, slot, [line]));
						if (why === "") await store.slot({ day, slot, answer: { ...answer, kept: true } }, root);
						return { why };
					}),
				),
		};
	});
}

/** An outcome from what went wrong (`""`: nothing). */
export const outcomeOf = ({ why }: { readonly why: string }): Outcome => ({
	kind: why === "" ? "done" : "failed",
	why,
});
