// What only the plugin's own facets share: the memory as a chat's worker reaches it for its agents, and as its owner
// alone reaches it from the page.

import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { vaultPlugin } from "./plugin.ts";

/** The folder a conversation works in, and the computer it is on: another one's folder is only a name on this laptop. */
export const Folder = obj({ path: str({ min: 1, max: 4_096 }), machine: str({ min: 1, max: 200 }) });
export type Folder = Static<typeof Folder>;

/** Who a run works for: the people whose messages it answers, and the other chats whose agents wrote to it. */
export const AskedBy = obj({ people: arr(PersonId), sessions: arr(SessionId) });
export type AskedBy = Static<typeof AskedBy>;

const Asking = { folder: union([Folder, nul()]), askedBy: AskedBy };

/** What a chat is told: the notes it gets, and the lines picked for it in the order they came. */
export const Told = obj({ notes: str(), lines: arr(str()) });
export type Told = Static<typeof Told>;

/** A passage of a document, as an agent gets it. */
export const FoundPassage = obj({
	file: str(),
	line: int(),
	heading: str(),
	text: str(),
	date: str(),
	dateKnownFrom: oneOf("text", "git", "document", "file"),
	older: bool(),
});

/** What a lookup came to. */
export const Looked = union([
	obj({ kind: lit("found"), passages: arr(FoundPassage), searched: arr(str()) }),
	obj({ kind: lit("nothing"), searched: arr(str()) }),
	obj({ kind: lit("failed"), why: str() }),
]);
export type Looked = Static<typeof Looked>;

/** What came of a wish to remember or forget. */
export const Remembered = union([
	/**
	 * `replaced`: what the line took the place of (`""`: nothing). `also`: other old lines about the same. `unchecked`: nobody
	 * could look for such lines.
	 */
	obj({ kind: lit("saved"), note: str(), line: str(), replaced: str(), also: arr(str()), unchecked: bool() }),
	/** Nothing was saved: these lines say something about the same. */
	obj({ kind: lit("touches"), lines: arr(str()) }),
	obj({ kind: lit("forgotten"), note: str(), line: str() }),
	/** `lines`: the notes there are, what a full one holds, or the lines that may be meant. */
	obj({ kind: lit("refused"), why: str(), lines: arr(str()) }),
]);
export type Remembered = Static<typeof Remembered>;

/** The longest line there can be. */
export const LINE_MAX = 1_000;

/** The longest question, and the longest message handed over: more is cut. */
export const QUESTION_MAX = 500;
export const SAID_MAX = 8_000;

/**
 * The memory for the agents of chat `session`, through its own worker. The server decides at each request: the switches
 * in effect for the chat, and whether everyone the run works for is an owner of the Pi.
 */
export const VaultAgent = vaultPlugin.remote("agent", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * What the run at hand is told; `null`: nothing, as it works for somebody else or this is switched off. `said`: his
		 * newest message and the end of the answer before it, `null` when no message of his is new. `had`: the lines the
		 * chat has already.
		 */
		tell: method(
			obj({
				...Asking,
				said: union([obj({ text: str({ max: SAID_MAX }), before: str({ max: SAID_MAX }) }), nul()]),
				had: arr(str({ max: 4_000 }), { max: 100 }),
			}),
			union([Told, nul()]),
		),
		/** Looks `question` up in his documents, in `project` too when it names another one. */
		look: method(
			obj({ ...Asking, question: str({ min: 1, max: QUESTION_MAX }), project: opt(str({ max: 100 })) }),
			Looked,
		),
		/** Saves a line (`remembering.ts`), in a run his own message started and nobody else had a hand in. */
		remember: method(
			obj({
				...Asking,
				text: str({ min: 1, max: LINE_MAX, pattern: "\\S" }),
				note: str({ max: 200 }),
				always: bool(),
				replaces: str({ max: 4_000 }),
				beside: bool(),
			}),
			Remembered,
		),
		/** Takes a line out, in such a run. */
		forget: method(obj({ ...Asking, line: str({ min: 1, max: 4_000 }) }), Remembered),
	},
});

/** A remembered line, as it stands in its note. */
export const LineView = obj({
	/** With its end, which says who and when. */
	text: str(),
	by: oneOf("you", "file", ""),
	date: str(),
	always: bool(),
	head: str(),
});
export type LineView = Static<typeof LineView>;

/** A note. */
export const NoteView = obj({
	file: str(),
	title: str(),
	kind: oneOf("about", "project", "other"),
	folders: arr(str()),
	/** How long the part is that chats always get, and how long it may be (0: no limit). */
	used: int(),
	limit: int(),
	problem: str(),
	/** Every heading a line can go under. */
	heads: arr(str()),
	lines: arr(LineView),
});
export type NoteView = Static<typeof NoteView>;

const SideView = obj({ text: str(), date: str(), by: oneOf("you", "file", ""), where: str() });

/** Something to settle. */
export const QuestionView = obj({
	id: str(),
	title: str(),
	sides: arr(SideView),
	why: str(),
	note: str(),
	/** How the line begins that an answer replaces. */
	line: str(),
	/** Which side agents get now: 0, 1, or -1 for neither. */
	use: int(),
});
export type QuestionView = Static<typeof QuestionView>;

/** A change of a note. */
export const ChangeView = obj({
	id: str(),
	at: int(),
	note: str(),
	by: oneOf("page", "chat", "outside"),
	before: str(),
	after: str(),
	/** For many lines at once: how many. */
	lines: int(),
});
export type ChangeView = Static<typeof ChangeView>;

/**
 * What became of a press: done, or why not. `changed`: something else stands there by now. `full`: the note would get too
 * long. `secret`: there is a password or key in it.
 */
export const Outcome = obj({
	kind: oneOf("done", "changed", "full", "secret", "failed"),
	why: str(),
	/** The change it made, for Undo; `""`: none. */
	change: str(),
});
export type Outcome = Static<typeof Outcome>;

const Text = str({ min: 1, max: LINE_MAX, pattern: "\\S" });
const File = str({ min: 1, max: 500 });
const Head = str({ max: 300 });
/** A line, by where it stands and what it says: when either changed, nothing happens to it. */
const Named = { file: File, head: Head, text: str({ min: 1, max: 20_000 }) };

/** What is remembered, for the owner alone. */
export const OwnMemory = vaultPlugin.remote("memory", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		notes: arr(NoteView),
		questions: arr(QuestionView),
		changes: arr(ChangeView),
		/** How many wait for his answer. */
		waiting: int(),
		/** Why the notes can't be read; `""`: they can. */
		problem: str(),
		/** The vault's name, for links to Obsidian. */
		vault: str(),
	},
	methods: {
		/** Puts other words in a line's place: his, from today. */
		change: method(obj({ ...Named, to: Text }), Outcome),
		/** Says that a line still holds, today. */
		confirm: method(obj(Named), Outcome),
		forget: method(obj(Named), Outcome),
		add: method(obj({ file: File, head: Head, text: Text }), Outcome),
		settle: method(
			obj({
				question: str({ min: 1, max: 100 }),
				pick: oneOf("first", "second", "both", "own"),
				text: str({ max: LINE_MAX }),
			}),
			Outcome,
		),
		undo: method(obj({ change: str({ min: 1, max: 100 }) }), Outcome),
		/** Which lines a chat of project `note` (`""`: none) would get for `text`; `why`: nobody can say now. */
		tryOut: method(obj({ text: Text, note: str({ max: 200 }) }), obj({ lines: arr(obj(Named)), why: str() })),
	},
});
