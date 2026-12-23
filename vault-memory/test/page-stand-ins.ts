// The server side of the page tests: the owner's object, with made-up notes. A press is noted and changes them simply; a test
// can give its own answer.

import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { MemoryPage, Pages } from "../contract.ts";
import { parseNote } from "../notes.ts";
import { type ChangeView, type NoteView, type Outcome, OwnMemory, type QuestionView } from "../own.ts";
import { ABOUT, BAKERY, PEOPLE } from "./fakes.ts";

export const DONE: Outcome = { kind: "done", why: "", change: "c1" };

/** A note as the server shows it. */
export function noteOf(file: string, text: string, limit = 0): NoteView {
	const { over: _over, retired: _retired, told, lines, ...note } = parseNote(file, text)!;
	return {
		...note,
		folders: [...note.folders],
		used: told.length,
		limit,
		heads: [...new Set(lines.map(({ head }) => head))],
		lines: lines.map((line) => ({ ...line })),
	};
}

export const NOTES = [
	noteOf("About me.md", ABOUT, 3_000),
	noteOf("People and things.md", PEOPLE),
	noteOf("Projects/Bakery.md", BAKERY, 2_500),
	noteOf(
		"Projects/Tea shop.md",
		"## Always\n- Wilma helps on Sundays. (you, 2026-12-05)\n- Loose tea only. (you, 2026-11-01)\n- No date here.\n",
		2_500,
	),
];

export const question = (id: string, more: Partial<QuestionView> = {}): QuestionView => ({
	id,
	title: `Question ${id}`,
	sides: [
		{ text: `First of ${id}`, date: "2026-12-02", by: "you", where: "" },
		{ text: `Second of ${id}`, date: "2026-12-11", by: "file", where: "~/plan.md" },
	],
	why: "Not clear",
	note: "Bakery",
	line: "",
	use: 0,
	...more,
});

export type Seed = {
	readonly owner?: boolean;
	readonly notes?: NoteView[];
	readonly questions?: QuestionView[];
	readonly changes?: ChangeView[];
	readonly problem?: string;
	readonly viewport?: PageStandInsOptions["viewport"];
};

export type World = Awaited<ReturnType<typeof openWorld>>;

export async function openWorld(seed: Seed = {}) {
	const owner = seed.owner ?? true;
	const notes = standInValue<NoteView[]>(seed.notes ?? NOTES);
	const questions = standInValue<QuestionView[]>(seed.questions ?? []);
	const changes = standInValue<ChangeView[]>(seed.changes ?? []);
	const problem = standInValue(seed.problem ?? "");
	const waiting = standInValue(questions.value.length);
	const calls: { method: string; args: unknown }[] = [];
	const answers: Record<string, unknown> = {};
	const call = async <T>(method: string, args: unknown, usual: T): Promise<T> => {
		calls.push({ method, args: structuredClone(args) });
		return (answers[method] ?? usual) as T;
	};
	const own: StandIn = {
		serve: (host) =>
			host.serve(
				OwnMemory,
				(_params, _principal, _admitted, self) => ({
					notes: notes.watch(self),
					questions: questions.watch(self),
					changes: changes.watch(self),
					waiting: waiting.watch(self),
					problem: problem.watch(self),
					vault: constant("my vault"),
					change: async (args) => call("change", args, DONE),
					confirm: async (args) => call("confirm", args, DONE),
					forget: async (args) => call("forget", args, DONE),
					add: async (args) => call("add", args, DONE),
					settle: async (args) => {
						const outcome = await call("settle", args, DONE);
						if (outcome.kind === "done")
							questions.set(questions.value.filter(({ id }) => id !== (args as { question: string }).question));
						return outcome;
					},
					undo: async (args) => call("undo", args, { ...DONE, change: "" }),
					tryOut: async (args) =>
						call("tryOut", args, { lines: [] as { file: string; head: string; text: string }[], why: "" }),
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	const thing = ids.thing("memory");
	const page: PageStandIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: MemoryPage.name, name: "Memory", ticks: ["read"] }],
			},
			selections: [{ selection: Pages, workspace: ids.workspace("pi"), rows: [thing] }],
			builtIns: ["things"],
			serve: [own],
			allowWarnings: "page.test.tsx checks them after each case",
			...(seed.viewport ? { viewport: seed.viewport } : {}),
		},
		context,
	);
	return {
		page,
		notes,
		questions,
		answers,
		/** The arguments of each call of `method`. */
		made: (method: string) => calls.filter((each) => each.method === method).map(({ args }) => args),
		close: () => page.close(context),
	};
}
