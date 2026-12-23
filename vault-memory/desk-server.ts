// The desk on the server: one for the Pi's life, which reads and writes the notes for the page and for the chats. It checks no
// caller; `page-server.ts` and `agent-server.ts` do.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	arr,
	BACKGROUND_CONTEXT,
	contribute,
	type FacetHost,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MemoryDesk } from "./memory-desk.ts";
import { ChangeView, NoteView, Outcome, QuestionView } from "./own.ts";
import { vaultPlugin } from "./plugin.ts";

/** How often the notes are looked at: a look asks the disk when a dozen files changed. */
const LOOK_MS = 3_000;

const Named = { file: str(), head: str(), text: str() };
/** Where it was asked: on the page or in a chat. */
const By = oneOf("page", "chat");

/** The desk, one for the Pi's life; it checks no caller. */
export const DeskHost = vaultPlugin.local("desk", {
	version: 1,
	params: {},
	members: {
		notes: arr(NoteView),
		questions: arr(QuestionView),
		changes: arr(ChangeView),
		problem: str(),
		change: method(obj({ ...Named, to: str(), by: By }), Outcome),
		confirm: method(obj({ ...Named, by: By }), Outcome),
		forget: method(obj({ ...Named, by: By }), Outcome),
		add: method(obj({ ...Named, by: By }), Outcome),
		settle: method(obj({ question: str(), pick: oneOf("first", "second", "both", "own"), text: str() }), Outcome),
		undo: method(obj({ change: str() }), Outcome),
		/** The notes as they are in the files at this moment. */
		read: method(obj({}), arr(NoteView)),
	},
});

/** Serves the desk on `host`. */
export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DeskHost, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const notes = self.writable<NoteView[]>([]);
		const questions = self.writable<QuestionView[]>([]);
		const changes = self.writable<ChangeView[]>([]);
		const problem = self.writable<string>("");
		const opened = self.open(
			async () => {
				const dir = join(runtime.value.dataDir, vaultPlugin.name);
				mkdirSync(dir, { recursive: true, mode: 0o700 });
				/** Only what is different goes to the open pages. */
				const put = <T>(into: { readonly value: T; set(next: T): void }, next: T) => {
					if (JSON.stringify(into.value) !== JSON.stringify(next)) into.set(next);
				};
				const desk = new MemoryDesk(dir, (shown) => {
					put(notes, [...shown.notes]);
					put(questions, [...shown.questions]);
					put(changes, [...shown.changes]);
					put(problem, shown.problem);
				});
				let looking = false;
				const look = async () => {
					if (looking) return;
					looking = true;
					try {
						await desk.refresh();
					} catch (error) {
						reportError("vault-memory: looking at the notes", error, BACKGROUND_CONTEXT);
					} finally {
						looking = false;
					}
				};
				await look();
				const timer = setInterval(() => void look(), LOOK_MS);
				return { desk, timer };
			},
			({ timer }) => clearInterval(timer),
		);
		const desk = () => opened.value.desk;
		return {
			notes: self.derive([notes], ([now]) => now),
			questions: self.derive([questions], ([now]) => now),
			changes: self.derive([changes], ([now]) => now),
			problem: self.derive([problem], ([now]) => now),
			// A change under way is finished, also when the page that asked goes.
			change: ({ to, by, ...line }) => desk().change(line, to, by),
			confirm: ({ by, ...line }) => desk().confirm(line, by),
			forget: ({ by, ...line }) => desk().forget(line, by),
			add: ({ by, ...line }) => desk().add(line, by),
			settle: ({ question, ...answer }) => desk().settle(question, answer),
			undo: ({ change }) => desk().undo(change),
			read: async () => {
				await desk().refresh();
				return notes.value;
			},
		};
	});
	// Held from the start: what somebody else changes is noticed while no page is open.
	contribute(host, vaultPlugin.id("watching"), (part) => {
		part.get(DeskHost, {});
	});
}
