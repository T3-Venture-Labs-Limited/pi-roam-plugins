// The server side of the page tests: the owner's journal. A press changes the state as the server would, unless the test
// gives its own answer.

import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { boardOf } from "../board.ts";
import { promiseOf, readNote, type Slot } from "../note.ts";
import {
	type Board,
	type Outcome,
	OwnJournal,
	type Settings,
	type Today,
	type Typed,
	type TypedOutcome,
} from "../own.ts";
import { FIRST_SETTINGS, NO_ANSWER } from "../store.ts";
import { manyDays, TEMPLATE } from "./fakes.ts";

/** Today with `more` of it another way. */
export const todayWith = (more: Partial<Today>): Today => ({ ...TODAY, ...more });

export const PHONE = { width: 390, height: 844, phone: true } as const;
export const DAY = "2026-12-22";
const DONE: Outcome = { kind: "done", why: "" };

const SLOT = { done: false, typed: null, version: 0, answer: NO_ANSWER };
const TODAY: Today = {
	day: DAY,
	slot: "morning",
	weekend: false,
	habits: [
		{ name: "Water the plants", done: false },
		{ name: "Read", done: false },
	],
	promise: { day: DAY, text: "", kept: "", block: "" },
	open: null,
	morning: SLOT,
	evening: SLOT,
	opening: "",
	story: {
		id: "lamp",
		title: "Lamp",
		source: "A made-up book",
		link: "https://example.test/lamp",
		text: "One.\n\nTwo.",
	},
	why: "",
	question: "What is still in the dark?",
	exercise: { id: "breathe", title: "Breathe slowly", source: "A handbook", link: "", text: "Sit down.", minutes: 1 },
	look: "",
	said: null,
	problem: "",
	times: FIRST_SETTINGS.times,
};

export const BOARD: Board = boardOf(
	Object.entries(manyDays("2026-12-21")).map(([day, text]) => ({ day, note: readNote(text, TEMPLATE) })),
	["Morning walk", "Water the plants", "Read", "Tidy desk"],
	DAY,
);

export type Seed = {
	readonly owner?: boolean;
	readonly today?: Partial<Today>;
	readonly before?: Today;
	readonly board?: Board;
	readonly due?: "" | "morning" | "evening";
	/** What the browser's storage has from an earlier visit. */
	readonly storage?: Record<string, string>;
	readonly viewport?: PageStandInsOptions["viewport"];
};

type Answer = (args: never) => unknown;

export type World = Awaited<ReturnType<typeof openWorld>>;

export async function openWorld(seed: Seed = {}) {
	const owner = seed.owner ?? true;
	const state = {
		today: standInValue<Today>({ ...TODAY, ...seed.today }),
		before: standInValue<Today | null>(seed.before ?? null),
		board: standInValue<Board>(seed.board ?? BOARD),
		due: standInValue<"" | "morning" | "evening">(seed.due ?? ""),
		settings: standInValue<Settings>(FIRST_SETTINGS),
		trouble: standInValue({ lists: "", guide: "" }),
	};
	const calls: { method: string; args: unknown }[] = [];
	const answers: Record<string, Answer> = {};
	const change = (more: Partial<Today>) => state.today.set({ ...state.today.value, ...more });
	/** What the server does with something typed: it takes it only from a page that knows the newest. */
	const keep = ({ slot, typed, from }: { slot: Slot; typed: Typed; from: number }): TypedOutcome => {
		const row = state.today.value[slot];
		if (row.version !== from) return { kind: "changed", why: "", version: row.version, typed: row.typed };
		change({ [slot]: { ...row, typed, version: from + 1 } });
		return { kind: "done", why: "", version: from + 1, typed };
	};
	const call = async <T>(method: string, args: unknown, usual: () => T): Promise<T> => {
		calls.push({ method, args: args === undefined ? undefined : structuredClone(args) });
		const own = answers[method];
		return own === undefined ? usual() : ((await own(args as never)) as T);
	};
	const own: StandIn = {
		serve: (host) =>
			host.serve(
				OwnJournal,
				(_params, _principal, _admitted, self) => ({
					today: state.today.watch(self),
					before: state.before.watch(self),
					board: state.board.watch(self),
					due: state.due.watch(self),
					settings: state.settings.watch(self),
					trouble: state.trouble.watch(self),
					typed: async (args) => call("typed", args, () => keep(args)),
					leave: async (args) =>
						call("leave", args, () => {
							state.before.set(null);
							return null;
						}),
					seen: async (args) => call("seen", args, () => null),
					habit: async (args) =>
						call("habit", args, () => {
							const { habits } = state.today.value;
							change({
								habits: habits.map((each) => (each.name === args.name ? { ...each, done: args.done } : each)),
							});
							return DONE;
						}),
					kept: async (args) =>
						call("kept", args, () => {
							const { promise, open } = state.today.value;
							if (args.day === promise.day)
								change({ promise: { ...promise, kept: args.kept, block: args.block } });
							if (args.day === open?.day) change({ open: null });
							return DONE;
						}),
					finish: async (args) =>
						call("finish", args, () => {
							const outcome = keep(args);
							const { slot, typed } = args;
							if (outcome.kind !== "done") return outcome;
							change({
								[slot]: { ...state.today.value[slot], done: true },
								...(slot === "morning" && typed.what !== ""
									? { promise: { day: DAY, text: promiseOf(typed.when, typed.what), kept: "", block: "" } }
									: {}),
							});
							return outcome;
						}),
					another: async (args) =>
						call("another", args, () => {
							change({
								story: { ...TODAY.story!, id: "kite", title: "Kite" },
								question: "What holds you?",
								why: "",
							});
							return null;
						}),
					keepAnswer: async (args) =>
						call("keepAnswer", args, () => {
							const slot = state.today.value[args.slot];
							change({ [args.slot]: { ...slot, answer: { ...slot.answer, kept: true } } });
							return DONE;
						}),
					choose: async (args) =>
						call("choose", args, () => {
							state.settings.set(args);
							return null;
						}),
					again: async () => call("again", undefined, () => null),
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	const page: PageStandIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			serve: [own],
			// Kept, not failed at once: the test file fails on any after each case.
			allowWarnings: "page.test.tsx checks them after each case",
			...(seed.storage ? { storage: seed.storage } : {}),
			...(seed.viewport ? { viewport: seed.viewport } : {}),
		},
		context,
	);
	return {
		page,
		answers,
		change,
		state,
		/** The arguments of each call of `method`. */
		made: (method: string) => calls.filter((each) => each.method === method).map(({ args }) => args),
		close: () => page.close(context),
	};
}
