// Content's work, side by side: the ideas of the day at their time or at his press, the work on his decisions, the drafts
// in Typefully, and what leaves by itself. One step at a time for each side, on a minute's look at the clock.

import { readFile } from "node:fs/promises";
import {
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	invalid,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type SessionId,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { endOf, firstMessage, isThere, modelNow, newChat, putAway } from "../chats.ts";
import { CONTENT_ENTRIES, ContentKind } from "../contract.ts";
import { lookMs, now, timeZone } from "../env.ts";
import { PlaceError } from "../places/types.ts";
import { needsPlugin } from "../plugin.ts";
import { SIDES, type Side } from "../sides.ts";
import { checkDue } from "../when.ts";
import { accountOf } from "./accounts.ts";
import { IdeasStore, type Job, type SideState } from "./ideas-store.ts";
import { keepPicture, type Logged, logDecision, logOutcome, readLog, slugOf } from "./logs.ts";
import type { Posts } from "./posts.ts";
import { SocialStore } from "./social.ts";
import { changePicture, postsOf, saveDraft, titlesOf, upload } from "./typefully.ts";
import { ideasText, notesOf, picturesText } from "./words.ts";

type Store = Reference<typeof IdeasStore>;

const _SEND_MS = 120_000;
const TITLES_MS = 60_000;
/** How long one draft may take, its picture's way to Typefully with it. */
const SAVE_MS = 4 * 60_000;
/** How long an agent may take, for ideas and for pictures. */
const STUCK_MS = { ideas: 60 * 60_000, pictures: 45 * 60_000 } as const;
const LATE_MS = 60_000;
/** How long a look into Typefully may take, and how long it holds: a page that opens looks again after that. */
const LOOK_MS = 90_000;
const FRESH_MS = 20_000;

const at = (): EpochMs => now() as EpochMs;

/** The day it is for him, `2026-12-23`. */
export const today = (): string =>
	Temporal.Instant.fromEpochMilliseconds(now()).toZonedDateTimeISO(timeZone()).toPlainDate().toString();

/** Whether the ideas of `side` are due: today's time has passed, and it isn't a weekend that he left out. */
export function ideasDue({
	settings: { on, time, weekdays },
	last,
	problem,
}: Pick<SideState, "settings" | "last" | "problem">): boolean {
	if (!on) return false;
	const here = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(timeZone());
	const at = here(now());
	// He had them written himself today, before their time.
	if (problem === "" && last !== 0 && here(last).toPlainDate().equals(at.toPlainDate())) return false;
	return !(weekdays && at.dayOfWeek > 5) && checkDue([time], last, now(), timeZone());
}

/** When the ideas come next by themselves (0: never). */
export function nextIdeas({ on, time, weekdays }: SideState["settings"]): EpochMs {
	if (!on) return 0 as EpochMs;
	const here = Temporal.Instant.fromEpochMilliseconds(now()).toZonedDateTimeISO(timeZone());
	for (let days = 0; days < 8; days++) {
		const then = here.toPlainDate().add({ days }).toZonedDateTime({ timeZone: timeZone(), plainTime: time });
		if (then.epochMilliseconds > now() && !(weekdays && then.dayOfWeek > 5)) return then.epochMilliseconds as EpochMs;
	}
	return 0 as EpochMs;
}

const stateOf = (store: Store, side: Side): SideState => store.sides.value.find((each) => each.side === side)!;

/** Where posts go, as his logs say it. */
export const onOf = ({ x, linkedin }: Posts): string =>
	[...(x.length > 0 ? ["X"] : []), ...(linkedin === "" ? [] : ["LinkedIn"])].join(" + ");

const loggedOf = ({ day, number, topic, pillar, sources, x, linkedin }: Job): Logged => ({
	day,
	number,
	topic,
	pillar,
	source: sources[0]?.url ?? "",
	on: onOf({ x, linkedin }),
});

/** Runs `fn`, whose failure must not hold up the work: a log he keeps can be away. */
async function tried(what: string, root: Ctx<PiRoamPrincipal>, fn: () => Promise<unknown>): Promise<void> {
	try {
		await fn();
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		reportError(`content: ${what}`, error, root);
	}
}

/** Starts an agent on `side` in a new locked chat, with `text` as its message. A failure ends the work, with the reason. */
async function start(
	store: Store,
	side: Side,
	work: "ideas" | "pictures",
	count: number,
	textOf: () => Promise<string>,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	let model = "";
	try {
		const pi = await (await root.get(Things, {})).pi({}, root);
		const choice = await modelNow(stateOf(store, side).settings.model, "medium", pi, root);
		model = choice.model;
		const text = await textOf();
		const session = await newChat(work === "ideas" ? "Post ideas" : "Pictures", ContentKind, choice, root);
		await store.chatMade({ session, now: at() }, root);
		if (!(await store.began({ side, work, session, day: today(), model, now: at() }, root))) return;
		await firstMessage(session, "Content", { kind: CONTENT_ENTRIES[work].kind, data: { count } }, text, root);
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		const why = error instanceof Error ? error.message : String(error);
		await store.ended({ side, work, problem: why.slice(0, 300), model }, root);
	}
}

async function playbookOf(side: Side): Promise<string> {
	const playbook = await readLog(side, "playbook");
	if (playbook === undefined) throw invalid("args", `The Playbook isn't there: ${accountOf(side).folder}`);
	return playbook;
}

/** Has ideas written for `side`. */
async function writeIdeas(store: Store, side: Side, root: Ctx<PiRoamPrincipal>): Promise<void> {
	// Whatever comes of it, it was today's: he sees what went wrong and says when to try again.
	await store.asked({ side, now: at() }, root);
	await start(
		store,
		side,
		"ideas",
		0,
		async () => {
			const signal = AbortSignal.any([
				AbortSignal.timeout(TITLES_MS),
				...(root.abortSignal ? [root.abortSignal] : []),
			]);
			const [playbook, feedback = "", posts = "", titles, voice] = await Promise.all([
				playbookOf(side),
				readLog(side, "feedback"),
				readLog(side, "posts"),
				// Without Typefully the logs still say what there was.
				titlesOf(side, signal).catch((error: unknown) => {
					if (root.abortSignal?.aborted === true) throw error;
					return [];
				}),
				Promise.all(accountOf(side).voice.map((path) => readFile(path, "utf8").catch(() => ""))),
			]);
			return ideasText(side, {
				day: today(),
				playbook,
				feedback,
				posts,
				titles,
				voice: voice.filter((text) => text !== ""),
			});
		},
		root,
	);
}

/** Writes his decisions in his logs. One that can't be written now, as the drive is away, is written at a later step. */
async function writeLogs(store: Store, side: Side, root: Ctx<PiRoamPrincipal>): Promise<void> {
	for (const job of await store.toLog({ side }, root)) {
		const decided = job.state === "rejected" ? "rejected" : job.before === null ? "approved" : "edited";
		await tried("the logs", root, async () => {
			const verdict = job.log === "picture" ? "picture" : decided;
			if (!(await logDecision(side, loggedOf(job), today(), verdict, job.reason))) return;
			await store.logged({ id: job.id }, root);
			if (job.log === "decision") await logOutcome(side, loggedOf(job), job.state, job.link);
		});
	}
}

/** Works on what he decided: his logs, then an agent for the pictures and for what can be learned. */
async function workOn(store: Store, side: Side, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const jobs = await store.take({ side }, root);
	await writeLogs(store, side, root);
	const forAgent = jobs.filter((job) => job.state === "approved" || job.reason !== "");
	if (forAgent.length === 0) {
		await store.ended({ side, work: "pictures", problem: "", model: "" }, root);
		return;
	}
	await start(
		store,
		side,
		"pictures",
		forAgent.length,
		async () => picturesText(side, forAgent, await playbookOf(side)),
		root,
	);
}

/** Makes the drafts that are ready, one after the other. */
async function saveReady(
	store: Store,
	social: Reference<typeof SocialStore>,
	side: Side,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	for (const job of await store.ready({ side }, root)) {
		const signal = AbortSignal.any([AbortSignal.timeout(SAVE_MS), ...(root.abortSignal ? [root.abortSignal] : [])]);
		try {
			let { media } = job;
			if (media === "" && job.path !== "") {
				media = await upload(side, slugOf(job.topic), await readFile(job.path), signal);
			}
			// From here on an answer may get lost: the next try looks for the draft first.
			await store.trying({ id: job.id, media }, root);
			if (job.draft > 0) {
				const became = await changePicture(side, job.draft, { from: job.old?.media ?? "", to: media }, signal);
				if (became !== "changed")
					throw new PlaceError(
						"failed",
						became === "scheduled"
							? "The draft is scheduled or published in Typefully, so its picture stays. The new one is here."
							: "The draft has no text in Typefully any more, so it was left alone",
					);
				await store.saved({ id: job.id, draft: job.draft, link: job.link }, root);
				continue;
			}
			const title = `${accountOf(side).title} ${job.day} · ${job.pillar} · ${job.topic}`;
			const { id, link } = await saveDraft(
				side,
				{ title, posts: job, notes: notesOf(job), media },
				job.trying,
				signal,
			);
			const post = {
				id,
				title,
				status: "draft",
				at: 0 as EpochMs,
				edited: at(),
				link,
				x: job.x.length > 0,
				linkedin: job.linkedin !== "",
			} as const;
			// First: the idea is only where its draft is.
			await social.made({ side, post }, root);
			await store.saved({ id: job.id, draft: id, link }, root);
			await tried("the Post log", root, () => logOutcome(side, loggedOf(job), "approved", link));
		} catch (error) {
			if (root.abortSignal?.aborted === true) throw error;
			if (!(error instanceof PlaceError) && !signal.aborted) reportError("content: a draft", error, root);
			const why =
				error instanceof PlaceError ? error.message : signal.aborted ? "It took too long" : "Something went wrong";
			await store.failed({ id: job.id, problem: why }, root);
		}
	}
}

/** Ends work whose end was never told: the chat went, it ended, or it takes longer than any such work. */
async function unstick(store: Store, side: Side, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const { session, work, workingAt } = stateOf(store, side);
	if (work === "" || now() - workingAt < LATE_MS) return;
	const problem = !(await isThere(session, root))
		? "The chat that worked on it is gone."
		: now() - workingAt >= STUCK_MS[work]
			? "It took too long."
			: await endOf(session, root);
	if (problem !== undefined) await store.ended({ side, work, problem, model: "" }, root);
}

/** What the owner's object asks for. */
export const ContentDesk = needsPlugin.local("content-desk", {
	version: 1,
	params: {},
	members: {
		/** Goes through what `side` has to do now; `write`: ideas too, whatever the time. Answers when that is under way. */
		step: method(obj({ side: oneOf(...SIDES), write: oneOf("due", "now") })),
		/** Looks into Typefully, unless it did a moment ago and `now` is false; a look under way is joined. */
		look: method(obj({ side: oneOf(...SIDES), now: bool() })),
	},
});

/** Serves `ContentDesk` and runs the clock on `host`. */
export function serveContentDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ContentDesk, (_params, self) => {
		const store = self.get(IdeasStore, {});
		const social = self.get(SocialStore, {});
		const runtime = self.registry(ServerRuntime);
		/** One step at a time for each side: a press waits for the clock's, and the other way round. */
		const last = new Map<Side, Promise<unknown>>();
		const step = async (side: Side, write: "due" | "now", root: Ctx<PiRoamPrincipal>) => {
			await unstick(store, side, root);
			await store.comeBack({ side }, root);
			await writeLogs(store, side, root);
			await saveReady(store, social, side, root);
			if (stateOf(store, side).work !== "") return;
			if (write === "now" || ideasDue(stateOf(store, side))) await writeIdeas(store, side, root);
			else if (await store.waits({ side, now: at() }, root)) await workOn(store, side, root);
		};
		const looking = new Map<Side, Promise<void>>();
		const look = async (side: Side, root: Ctx<PiRoamPrincipal>) => {
			const began = at();
			try {
				const signal = AbortSignal.any([
					AbortSignal.timeout(LOOK_MS),
					...(root.abortSignal ? [root.abortSignal] : []),
				]);
				await social.found({ side, posts: await postsOf(side, signal), began }, root);
			} catch (error) {
				if (root.abortSignal?.aborted === true) throw error;
				if (!(error instanceof PlaceError)) reportError("content: looking into Typefully", error, root);
				await social.failed(
					{ side, problem: error instanceof PlaceError ? error.message : "It took too long" },
					root,
				);
			}
		};
		return {
			look: async ({ side, now: again }) => {
				const seen = social.seen.value.find((each) => each.side === side)!;
				const under = looking.get(side);
				if (under === undefined && !again && seen.problem === "" && now() - seen.at < FRESH_MS) return null;
				const next =
					under ??
					runtime.value.host
						.root((root) => look(side, root), BACKGROUND_CONTEXT)
						.finally(() => looking.delete(side));
				looking.set(side, next);
				await next;
				return null;
			},
			step: async ({ side, write }) => {
				const next = (last.get(side) ?? Promise.resolve())
					.catch(() => {})
					.then(() => runtime.value.host.root((root) => step(side, write, root), BACKGROUND_CONTEXT));
				last.set(side, next);
				await next;
				return null;
			},
		};
	});
	contribute(host, needsPlugin.id("content-clock"), (self) => {
		const store = self.get(IdeasStore, {});
		const desk = self.get(ContentDesk, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) =>
			runtime.value.host.root(async (root) => {
				for (;;) {
					await tried("the clock", root, async () => {
						for (const job of await store.tick({ now: at() }, root))
							await logOutcome(job.side, loggedOf(job), "expired (no answer)", "");
					});
					await Promise.all(
						SIDES.map((side) =>
							tried(`the work for ${side}`, root, () => desk.step({ side, write: "due" }, root)),
						),
					);
					await tried("putting chats away", root, async () => {
						const busy = store.sides.value.filter(({ work }) => work !== "").map(({ session }) => session);
						const free = (await store.chats({}, root)).filter(({ session }) => !busy.includes(session));
						await putAway(free, undefined, (gone) => store.chatGone(gone, root), root);
					});
					await sleep(lookMs(), root);
				}
			}, ctx),
		);
	});
}

/** Keeps a drawn picture for idea `id` and tells the store. */
export async function keep(
	store: Store,
	id: string,
	png: Uint8Array,
	alt: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const job = await store.job({ id }, ctx);
	if (job === null) return;
	const inDraft = job.draft > 0 ? (job.old?.path ?? job.path) : "";
	await store.drawn({ id, path: await keepPicture(job.side, job, inDraft, png), alt }, ctx);
}

/** The side whose agent works in chat `session`; `undefined`: none does. */
export const sideOfChat = (store: Store, session: SessionId): SideState | undefined =>
	store.sides.value.find((each) => each.work !== "" && each.session === session);
