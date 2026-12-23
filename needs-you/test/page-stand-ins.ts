// The server side of the page tests: the owner's object of an Inbox. State is changed live by a test; a press changes it
// as the server would, unless the test gives its own answer.

import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { CONTENTS, INBOXES, Pages } from "../contract.ts";
import type { Learning, Lesson } from "../lessons/forms.ts";
import {
	type Checks,
	type NeedsSettings,
	type Outcome,
	OwnInbox,
	type PlaceState,
	type Row,
	type Talk,
} from "../own.ts";

export const MINUTE = 60_000;
export const PHONE = { width: 390, height: 844, phone: true } as const;
export const DONE: Outcome = { kind: "done", why: "" };

export function talk(id: string, more: Partial<Talk> = {}): Talk {
	const at = Date.now() - 60 * MINUTE;
	return {
		talk: id,
		place: "whatsapp",
		who: `Who ${id}`,
		subject: "",
		link: "",
		to: [],
		cc: [],
		version: `${id}-v1`,
		since: at as Talk["since"],
		messages: [{ mine: false, who: `Who ${id}`, text: `Hello from ${id}`, at }],
		group: "simple",
		left: false,
		reason: "",
		draft: `Draft for ${id}`,
		task: { title: "", priority: 2 },
		writing: false,
		saving: false,
		problem: "",
		...more,
	};
}

const markOf = (of: Talk) => JSON.stringify(of);

const rowOf = (of: Talk): Row => ({
	talk: of.talk,
	mark: markOf(of),
	place: of.place,
	who: of.who,
	line: (of.group === "skipped" ? of.reason : of.subject || of.messages.at(-1)!.text).slice(0, 120),
	at: of.messages.at(-1)!.at as Row["at"],
	group: of.group,
	left: of.left,
	writing: of.writing,
	saving: of.saving,
});

export const place = (name: PlaceState["place"], more: Partial<PlaceState> = {}): PlaceState => ({
	place: name,
	kind: "ok",
	why: "",
	since: 0 as PlaceState["since"],
	left: 0,
	...more,
});

const NO_CHECKS: Checks = {
	last: 0 as Checks["last"],
	next: 0 as Checks["next"],
	checking: false,
	places: [],
	drafts: { problem: "", model: "" },
};

const SETTINGS: NeedsSettings = { times: ["11:00", "13:00"], off: [], model: null, autoTasks: false };

const LISTS = {
	reply: ["wrong", "important", "simple", "new"],
	todo: ["task"],
	skipped: ["skipped"],
	unsorted: ["unsorted"],
	drafts: ["draft"],
} as const satisfies Record<string, readonly Talk["group"][]>;

export type Seed = {
	readonly owner?: boolean;
	readonly talks?: readonly Talk[];
	readonly checks?: Partial<Checks>;
	readonly lessons?: readonly Lesson[];
	readonly learning?: Partial<Learning>;
	readonly viewport?: PageStandInsOptions["viewport"];
};

/** What a test gives to answer a method itself (the state then stays as it is, unless the test changes it). */
type Answer = (args: never) => unknown;

export type World = Awaited<ReturnType<typeof openWorld>>;

export async function openWorld(seed: Seed = {}) {
	const owner = seed.owner ?? true;
	let talks: readonly Talk[] = [];
	const state = {
		reply: standInValue<Row[]>([]),
		todo: standInValue<Row[]>([]),
		skipped: standInValue<Row[]>([]),
		unsorted: standInValue<Row[]>([]),
		drafts: standInValue<Row[]>([]),
		counts: standInValue({ reply: 0, todo: 0, unsorted: 0, drafts: 0 }),
		checks: standInValue<Checks>({ ...NO_CHECKS, ...seed.checks }),
		settings: standInValue<NeedsSettings>(SETTINGS),
		lessons: standInValue<Lesson[]>([...(seed.lessons ?? [])]),
		learning: standInValue<Learning>({ problem: "", used: 0, same: 0, working: false, ...seed.learning }),
	};
	/** The lessons he took out. */
	const out: Lesson[] = [];
	const calls: { method: string; args: unknown }[] = [];
	const answers: Record<string, Answer> = {};
	/** The lists as the server makes them, in the order the test gave. */
	const set = (next: readonly Talk[]) => {
		talks = next;
		for (const name of Object.keys(LISTS) as (keyof typeof LISTS)[]) {
			const groups: readonly Talk["group"][] = LISTS[name];
			state[name].set(talks.filter(({ group }) => groups.includes(group)).map(rowOf));
		}
		state.counts.set({
			reply: state.reply.value.length,
			todo: state.todo.value.length,
			unsorted: state.unsorted.value.length,
			drafts: state.drafts.value.length,
		});
	};
	set(seed.talks ?? []);
	const change = (id: string, more: Partial<Talk>) =>
		set(talks.map((each) => (each.talk === id ? { ...each, ...more } : each)));
	const removed = new Map<string, Talk>();
	const drop = ({ talk: id }: { talk: string }) => {
		const found = talks.find((each) => each.talk === id);
		if (found === undefined) return DONE;
		removed.set(id, found);
		set(talks.filter((each) => each !== found));
		return DONE;
	};
	const call = async <T>(method: string, args: unknown, usual: () => T): Promise<T> => {
		calls.push({ method, args: args === undefined ? undefined : structuredClone(args) });
		const own = answers[method];
		return own === undefined ? usual() : ((await own(args as never)) as T);
	};
	const own: StandIn = {
		serve: (host) =>
			host.serve(
				OwnInbox,
				(_params, _principal, _admitted, self) => ({
					reply: state.reply.watch(self),
					todo: state.todo.watch(self),
					skipped: state.skipped.watch(self),
					unsorted: state.unsorted.watch(self),
					drafts: state.drafts.watch(self),
					counts: state.counts.watch(self),
					checks: state.checks.watch(self),
					settings: state.settings.watch(self),
					lessons: state.lessons.watch(self),
					learning: state.learning.watch(self),
					read: async (args) =>
						call("read", args, () => {
							const found = talks.find((each) => each.talk === args.talk);
							return found === undefined ? null : { mark: markOf(found), talk: found };
						}),
					check: async () => call("check", undefined, () => null),
					save: async (args) =>
						call("save", args, () => {
							change(args.talk, { group: "draft", draft: args.text });
							return DONE;
						}),
					noReply: async (args) => call("noReply", args, () => drop(args)),
					later: async (args) => call("later", args, () => drop(args)),
					undo: async (args) =>
						call("undo", args, () => {
							const back = removed.get(args.talk);
							if (back) set([...talks, back]);
							return DONE;
						}),
					redraft: async (args) =>
						call("redraft", args, () => {
							change(args.talk, { group: args.why === "wanted" ? "important" : "simple", writing: true });
							return DONE;
						}),
					open: async (args) => call("open", args, () => DONE),
					addTask: async (args) => call("addTask", args, () => drop(args)),
					keepLesson: async (args) =>
						call("keepLesson", args, () => {
							const { id, text, where } = args;
							const old = state.lessons.value.filter((each) => each.id !== id);
							const at = Date.now() as Lesson["at"];
							state.lessons.set([{ id: id || "new", text, where, from: "me", at }, ...old]);
							return { refused: "" };
						}),
					removeLesson: async (args) =>
						call("removeLesson", args, () => {
							const { lessons } = state;
							const gone = lessons.value.find(({ id }) => id === args.id);
							if (args.gone && gone !== undefined) out.push(gone);
							const back = args.gone ? [] : out.splice(0);
							lessons.set([...back, ...lessons.value.filter(({ id }) => id !== args.id)]);
							return { refused: "" };
						}),
					draftAgain: async () => call("draftAgain", undefined, () => null),
					choose: async (args) =>
						call("choose", args, () => {
							state.settings.set(args);
							return null;
						}),
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	const page: PageStandIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [...Object.values(INBOXES), ...Object.values(CONTENTS)].map(({ name }) => ({
					thing: ids.thing(name),
					kind: name,
					name: "Inbox",
					ticks: ["read"],
				})),
			},
			selections: [
				{
					selection: Pages,
					workspace: ids.workspace("pi"),
					rows: [...Object.values(INBOXES), ...Object.values(CONTENTS)].map(({ name }) => ids.thing(name)),
				},
			],
			builtIns: ["things"],
			serve: [own],
			// Kept, not failed at once: the test file says which warnings it knows, and fails on any other.
			allowWarnings: "page.test.tsx checks them after each case",
			...(seed.viewport ? { viewport: seed.viewport } : {}),
		},
		context,
	);
	return {
		page,
		calls,
		answers,
		set,
		change,
		talks: () => talks,
		lessons: (next: readonly Lesson[]) => state.lessons.set([...next]),
		checks: (more: Partial<Checks>) => state.checks.set({ ...state.checks.value, ...more }),
		/** The arguments of each call of `method`. */
		made: (method: string) => calls.filter((each) => each.method === method).map(({ args }) => args),
		close: () => page.close(context),
	};
}
