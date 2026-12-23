// The Inboxes on the server: the two things, the store of who waits, the checks and drafts, the owner's object of each
// side, and the one the drafting chat's own worker reaches.

import { createHash } from "node:crypto";
import {
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type EpochMs,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveContent } from "./content/server.ts";
import { CompanyInbox, OldPage, PersonalInbox } from "./contract.ts";
import { Desk, serveDesk } from "./desk.ts";
import { serveDraftingKind } from "./drafting.ts";
import { now, timeZone } from "./env.ts";
import { serveHomes } from "./homes.ts";
import type { Lesson } from "./lessons/forms.ts";
import { LessonsStore, serveLessonsStore } from "./lessons/store.ts";
import { DraftingChat, type Outcome, OwnInbox, type Row, type Talk } from "./own.ts";
import * as beeper from "./places/beeper.ts";
import { type Conversation, PlaceError } from "./places/types.ts";
import { serveRetired } from "./retired.ts";
import { saveReply, saveTask } from "./saving.ts";
import { sideOf } from "./sides.ts";
import { serveTalksStore, TalksStore } from "./talks-store.ts";
import { nextCheck, snoozeEnd } from "./when.ts";

const outcome = (kind: Outcome["kind"]): Outcome => ({ kind, why: "" });

/** What the quick answers at Reject say, as his words. */
const REASONS = { tone: "Wrong tone", long: "Too long", wanted: "" } as const;

/** The longest line of a list: it shows about half of it. */
const LINE_MAX = 120;

/** Text as one short line. */
const lineOf = (text: string): string => {
	const line = text
		.slice(0, LINE_MAX * 4)
		.replace(/\s+/g, " ")
		.trim();
	return line.length <= LINE_MAX ? line : `${line.slice(0, LINE_MAX - 1)}…`;
};

/** Another one for anything the page shows of `talk`. */
const markOf = (talk: Talk): string =>
	createHash("sha256").update(JSON.stringify(talk)).digest("base64url").slice(0, 12);

const newest = (talk: Talk): EpochMs => (talk.messages.at(-1)?.at ?? talk.since) as EpochMs;

/** `talk` as a line of its list. */
export function rowOf(talk: Talk): Row {
	const { group, reason, subject, messages, task } = talk;
	const own = talk.left
		? ""
		: group === "skipped"
			? reason
			: group === "task"
				? task.title
				: group === "wrong"
					? talk.problem
					: subject;
	return {
		talk: talk.talk,
		mark: markOf(talk),
		place: talk.place,
		who: lineOf(talk.who),
		line: lineOf(own || subject || (messages.at(-1)?.text ?? "")),
		at: newest(talk),
		group,
		left: talk.left,
		writing: talk.writing,
		saving: talk.saving,
	};
}

/** The groups of each list; in the first the order of the page. */
const LISTS = {
	reply: ["wrong", "important", "simple", "new"],
	todo: ["task"],
	skipped: ["skipped"],
	unsorted: ["unsorted"],
	drafts: ["draft"],
} as const satisfies Record<string, readonly Talk["group"][]>;

const FIRST: readonly Talk["group"][] = ["wrong", "important"];

/** Those on top come first; the newest first in each. */
const inOrder = (a: Row, b: Row): number => {
	const rank = ({ group }: Row) => (FIRST.includes(group) ? FIRST.indexOf(group) : FIRST.length);
	return rank(a) - rank(b) || b.at - a.at;
};

export default defineFacet((host) => {
	const there = { implement: () => ({ ready: () => constant<boolean>(true) }) };
	thingServer(host, PersonalInbox, there);
	thingServer(host, CompanyInbox, there);
	thingServer(host, OldPage, there);
	serveRetired(host);
	serveTalksStore(host);
	serveLessonsStore(host);
	serveDraftingKind(host);
	serveDesk(host);
	serveHomes(host);
	serveContent(host);
	host.serve(
		OwnInbox,
		({ side }, _principal, _admitted, self) => {
			const talks = self.get(TalksStore, {});
			const lessons = self.get(LessonsStore, {});
			const desk = self.get(Desk, {});
			const runtime = self.registry(ServerRuntime);
			/** To its end, also when the page that asked goes: what he pressed is under way already. */
			const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				runtime.value.host.root(fn, BACKGROUND_CONTEXT);
			/** This side's lines; one being saved has left its list. */
			const rows = self.derive([talks.talks], ([all]) =>
				all
					.filter(({ place }) => sideOf(place) === side)
					.map(rowOf)
					.sort(inOrder),
			);
			const list = (name: keyof typeof LISTS) =>
				self.derive([rows], ([all]) => {
					const groups: readonly Talk["group"][] = LISTS[name];
					return all.filter(({ group }) => groups.includes(group));
				});
			const reply = list("reply");
			const todo = list("todo");
			const unsorted = list("unsorted");
			const drafts = list("drafts");
			const waiting = (all: readonly Row[]) => all.filter(({ saving }) => !saving).length;
			return {
				reply,
				todo,
				skipped: list("skipped"),
				unsorted,
				drafts,
				counts: self.derive([reply, todo, unsorted, drafts], ([a, b, c, d]) => ({
					reply: waiting(a),
					todo: waiting(b),
					unsorted: c.length,
					drafts: d.length,
				})),
				settings: talks.settings,
				lessons: self.derive([lessons.lessons], ([all]): Lesson[] =>
					all.filter((each) => each.side === side).map(({ lesson }) => lesson),
				),
				learning: self.derive([lessons.counts, lessons.round], ([counts, round]) => ({
					...counts[side],
					problem: round.problem === "" || round.side !== side ? "" : round.problem,
					working: round.workingAt !== 0 && round.side === side,
				})),
				checks: self.derive(
					[talks.last, talks.settings, talks.checking, talks.places, talks.drafts],
					([last, { times, off }, checking, places, drafting]) => ({
						last,
						next: (nextCheck(times, Math.max(now(), last), timeZone()) ?? 0) as EpochMs,
						checking,
						places: places.filter(({ place }) => sideOf(place) === side && !off.includes(place)),
						drafts: drafting,
					}),
				),
				read: async ({ talk }) => {
					const found = talks.talks.value.find((each) => each.talk === talk);
					return found === undefined || sideOf(found.place) !== side ? null : { mark: markOf(found), talk: found };
				},
				check: async (_args, ctx) => desk.check({}, ctx),
				save: (reply) => asServer((root) => saveReply(talks, lessons, reply, root)),
				noReply: async (named, ctx) => outcome(await talks.noReply({ ...named, now: now() as EpochMs }, ctx)),
				later: async ({ talk, version, until }, ctx) =>
					outcome(await talks.snooze({ talk, version, until: snoozeEnd(until, now(), timeZone()) }, ctx)),
				undo: async (named, ctx) => outcome(await talks.undo(named, ctx)),
				redraft: ({ talk, version, why, words }) =>
					asServer(async (root) => {
						const at = now() as EpochMs;
						const said = why === "words" ? words.trim() : REASONS[why];
						if (why === "words" && said === "") return outcome("changed");
						const found = said === "" ? null : await talks.one({ talk, version }, root);
						// First: his words must be there when the new suggestion is asked for.
						// They wrote again and nothing is suggested yet: there is nothing here to reject.
						if (found !== null && found.draft === "") return outcome("changed");
						const pair =
							found === null
								? undefined
								: await lessons.rejected(
										{
											talk,
											version,
											who: (found.conversation as Conversation).who,
											place: (found.conversation as Conversation).place,
											text: found.draft,
											words: said,
											now: at,
										},
										root,
									);
						const done = await talks.redraft({ talk, version, why, now: at }, root);
						if (done !== "done" && pair !== undefined) await lessons.unreject(pair, root);
						return outcome(done);
					}),
				keepLesson: ({ id, text, where }, ctx) =>
					lessons.keep({ side, id, text, where, now: now() as EpochMs }, ctx),
				removeLesson: ({ id, gone }, ctx) => lessons.remove({ side, id, gone, now: now() as EpochMs }, ctx),
				open: async (named, ctx) => {
					const found = await talks.one(named, ctx);
					if (found === null) return outcome("changed");
					try {
						// Written by our own reading alone (`TalksStore.found`).
						await beeper.open(found.conversation as Conversation, AbortSignal.timeout(15_000));
						return outcome("done");
					} catch (error) {
						return {
							kind: "failed",
							why: error instanceof PlaceError ? error.message : "Beeper did not open it",
						};
					}
				},
				addTask: (named) => asServer((root) => saveTask(talks, named, root)),
				draftAgain: async (_args, ctx) => {
					await talks.again({}, ctx);
					return desk.draft({}, ctx);
				},
				choose: (settings, ctx) => talks.choose(settings, ctx),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		DraftingChat,
		({ session }, _principal, _admitted, self) => {
			const talks = self.get(TalksStore, {});
			const lessons = self.get(LessonsStore, {});
			const learning = () => {
				const { session: at, workingAt } = lessons.round.value;
				return at === session && workingAt !== 0;
			};
			return {
				ended: async ({ problem }, ctx) => {
					if (learning())
						return lessons.ended(
							{ side: lessons.round.value.side, problem: problem.slice(0, 300), now: now() as EpochMs },
							ctx,
						);
					// An older drafting chat he wrote in, or any other: nothing waits for it.
					const { session: drafting, workingAt } = talks.round.value;
					if (drafting === session && workingAt !== 0)
						await talks.answered({ problem: problem.slice(0, 300), model: talks.drafts.value.model }, ctx);
					return null;
				},
				decide: async (verdict, ctx) => {
					const { session: drafting, workingAt } = talks.round.value;
					if (drafting !== session || workingAt === 0)
						throw forbidden("needs-you: the drafting chat at work only");
					const said = await talks.decide(verdict, ctx);
					if (said !== "done")
						throw invalid(
							"args",
							"needs-you: that item isn't one you were given, or it was handled meanwhile; go on",
						);
					// Beside what he sends in the end, it is what he teaches with.
					const { item: talk, version } = verdict;
					const found = await talks.one({ talk, version }, ctx);
					if (found !== null && found.draft !== "") {
						const { place, account, key, who } = found.conversation as Conversation;
						const at = now() as EpochMs;
						await lessons.suggested({ talk, version, place, account, key, who, text: found.draft, now: at }, ctx);
					}
					return null;
				},
				lesson: async (lesson, ctx) => {
					if (!learning()) throw forbidden("needs-you: the learning chat at work only");
					return lessons.learn({ ...lesson, now: now() as EpochMs }, ctx);
				},
			};
		},
		{ admit: ({ session }, principal) => constant(ownWorker(session, principal)) },
	);
});

/** Admits chat `session`'s own worker alone. */
function ownWorker(session: string, principal: PiRoamPrincipal) {
	return principal.kind === "worker" && principal.session === session
		? allow({})
		: deny("needs-you: a chat's own agents only");
}
