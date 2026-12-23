// What keeps moving on the server: the queue to Langfuse, the questions to Jev, and the cut-off his marks give. One object
// for the Pi's life; nothing here is ever waited for by a chat.

import { join } from "node:path";
import {
	arr,
	bool,
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	int,
	method,
	num,
	obj,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	sleep,
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { timeZone } from "./clock.ts";
import { langfuseUrl, lookMs } from "./env.ts";
import { Jev, JevError } from "./jev.ts";
import { Keys } from "./keys.ts";
import { Langfuse } from "./langfuse.ts";
import { chanceOf, cutoffOf, NO_CUTOFF, type Usual, usualFrom, weekOf, wentWrong } from "./numbers.ts";
import { Judge } from "./own.ts";
import { langfusePlugin } from "./plugin.ts";
import { Queue, type Score } from "./queue.ts";
import { doneScore, factScores, findingScore, markScore, replyScores, thumbScore } from "./scores.ts";
import { Sender } from "./sender.ts";
import { RunsStore, type StoredRun } from "./store.ts";

/** What Jev may cost a week, in dollars. */
const WEEK_MAX = 1;
const AT_ONCE = 4;
/** How long Jev is left alone at most after it failed. */
const ASK_AGAIN_MAX = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
/** The runs that say what is usual. */
export const USUAL_MS = 28 * DAY;

export const Hub = langfusePlugin.local("hub", {
	version: 1,
	params: {},
	members: {
		sending: obj({ trouble: str(), waiting: int(), dropped: int() }),
		/** What Langfuse keeps of a run, as JSON; refused with why when it can't be read. */
		recorded: method(obj({ trace: str() }), str()),
		/** What its own evaluators said of `traces`. */
		trial: method(
			obj({ names: arr(str()), traces: arr(str()) }),
			arr(obj({ trace: str(), name: str(), value: num(), at: int<EpochMs>() })),
		),
		link: str(),
		judge: Judge,
		put: method(obj({ trace: str(), part: str(), body: str() })),
		/** A run was kept: its facts get their scores; with `again` those that no longer hold go. */
		added: method(obj({ trace: str(), again: bool() })),
		rated: method(obj({ trace: str() })),
		marked: method(obj({ trace: str() })),
		found: method(obj({ trace: str(), kind: str(), verdict: str(), comment: str() })),
	},
});

const FIRST: Judge = {
	cutoff: NO_CUTOFF,
	flagged: { yes: 0, of: 0 },
	found: { yes: 0, of: 0 },
	marks: 0,
	cards: 0,
	spent: 0,
	stopped: false,
	trouble: "",
};

export function serveHub(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Hub, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(RunsStore, {});
		const sending = self.writable({ trouble: "", waiting: 0, dropped: 0 });
		const link = self.writable<string>("");
		const judge = self.writable<Judge>(FIRST);
		const opened = self.open(
			async () => {
				const queue = new Queue(join(runtime.value.dataDir, "plugin-data", langfusePlugin.name, "queue"));
				const keys = new Keys();
				const langfuse = new Langfuse(keys);
				const tell = () => {
					const next = { trouble: sender.trouble, waiting: queue.waiting, dropped: queue.dropped };
					const now = sending.value;
					if (next.trouble !== now.trouble || next.waiting !== now.waiting || next.dropped !== now.dropped)
						sending.set(next);
				};
				const sender: Sender = new Sender(queue, langfuse, tell);
				return { queue, langfuse, sender, tell, jev: new Jev(keys) };
			},
			() => {},
		);
		let usual: { readonly day: number; readonly limits: Usual } | undefined;
		/** What is usual changes slowly: told once for each day of runs. */
		const usualFor = async (at: number, ctx: Ctx<PiRoamPrincipal>): Promise<Usual> => {
			const day = Math.floor(at / DAY);
			if (usual?.day !== day) usual = { day, limits: await usualOf(store, at, ctx) };
			return usual.limits;
		};
		const score = (scores: readonly Score[]) => {
			for (const one of scores) opened.value.queue.putScore(one);
			opened.value.tell();
		};
		const scored = async (trace: string, of: (run: StoredRun) => Score, ctx: Ctx<PiRoamPrincipal>) => {
			const run = await store.one({ trace }, ctx);
			if (run !== null) score([of(run)]);
			return null;
		};
		/** The cut-off anew from his marks; the runs it now calls corrected after "done" get their score. */
		const recount = async (ctx: Ctx<PiRoamPrincipal>) => {
			const judged = await store.judged({}, ctx);
			const next = cutoffOf(judged);
			const week = weekOf(Date.now(), timeZone(), 0).from as EpochMs;
			const spent = await store.spent({ week }, ctx);
			if (next.cutoff !== judge.value.cutoff && judge.value !== FIRST)
				score(
					judged
						.filter(({ saysDone }) => saysDone)
						.map((run) => doneScore(run, wentWrong(run, next.cutoff) === true)),
				);
			judge.set({
				...judge.value,
				...next,
				cards: (await store.cards({}, ctx)).length,
				spent,
				stopped: spent >= WEEK_MAX,
			});
		};
		/** Asks Jev what waits, a few at a time, until nothing does or it can't. */
		let fails = 0;
		let askAfter = 0;
		const ask = async (ctx: Ctx<PiRoamPrincipal>) => {
			if (Date.now() < askAfter) return;
			for (;;) {
				const week = weekOf(Date.now(), timeZone(), 0).from as EpochMs;
				if ((await store.spent({ week }, ctx)) >= WEEK_MAX) return;
				const questions = await store.questions({ limit: AT_ONCE }, ctx);
				if (questions.length === 0) return;
				const signal = ctx.abortSignal ?? AbortSignal.timeout(DAY);
				const answered = await Promise.allSettled(
					questions.map(async ({ trace, text }) => {
						const verdict = await opened.value.jev.ask(text, signal);
						const run = await store.judge({ trace, ...verdict, week }, ctx);
						if (run === null) return;
						score(replyScores(run));
						if (run.saysDone && judge.value.cutoff !== NO_CUTOFF && chanceOf(run) >= judge.value.cutoff)
							score([doneScore(run, true)]);
					}),
				);
				const failed = answered.flatMap((one, i) =>
					one.status === "rejected" ? [{ trace: questions[i]!.trace, error: one.reason as unknown }] : [],
				);
				ctx.abortSignal?.throwIfAborted();
				const trouble =
					failed.length === 0
						? ""
						: failed[0]!.error instanceof JevError
							? failed[0]!.error.message
							: "Jev's answers could not be kept.";
				if (trouble !== judge.value.trouble) judge.set({ ...judge.value, trouble });
				if (failed.length === 0) {
					fails = 0;
					continue;
				}
				// One that was answered, only not well, has cost something and is tried a few times. Nobody there is no fault of
				// a question, unless the others got their answer.
				const unwell = failed.filter(({ error }) => error instanceof JevError && error.cost >= 0);
				for (const { error } of unwell) await store.spend({ cost: (error as JevError).cost, week }, ctx);
				const counted = failed.length < questions.length ? failed : unwell;
				if (counted.length > 0) await store.unanswered({ traces: counted.map(({ trace }) => trace) }, ctx);
				fails += 1;
				askAfter = Date.now() + Math.min(lookMs() * 2 ** fails, ASK_AGAIN_MAX);
				return;
			}
		};
		self.onLive((live) =>
			runtime.value.host.root(async (root) => {
				const tried = async (what: string, fn: () => Promise<unknown>) => {
					try {
						await fn();
					} catch (error) {
						if (root.abortSignal?.aborted === true) throw error;
						reportError(`langfuse: ${what}`, error, root);
					}
				};
				const signal = root.abortSignal ?? AbortSignal.timeout(DAY);
				// A stop between keeping something and queueing its scores: those of the last day are sent once more. Each has
				// its id and date for good, so nothing is there twice.
				await tried("sending the last day's scores", async () => {
					const now = Date.now();
					for (const run of await store.lately({ since: (now - DAY) as EpochMs }, root)) {
						score(factScores(run, await usualFor(run.startedAt, root)));
						if (run.corrected >= 0) score(replyScores(run));
						if (run.rating.thumb !== "none") score([thumbScore(run)]);
						if (run.mark !== "") score([markScore(run)]);
					}
				});
				let counted = -1;
				let tidied = 0;
				for (;;) {
					await tried("sending", () => opened.value.sender.empty(signal));
					if (link.value === "" && opened.value.sender.trouble === "")
						await opened.value.langfuse.project(signal).then(
							({ id }) =>
								link.set(
									`${langfuseUrl().replace("127.0.0.1", "localhost")}/project/${encodeURIComponent(id)}`,
								),
							// Its trouble shows with the next thing sent.
							() => {},
						);
					await tried("asking Jev", () => ask(root));
					if (store.revision.value !== counted) {
						counted = store.revision.value;
						await tried("counting marks", () => recount(root));
					}
					if (Date.now() - tidied > DAY) {
						tidied = Date.now();
						await tried("deleting old texts", () => store.tidy({ now: tidied as EpochMs }, root));
					}
					await sleep(lookMs(), root);
				}
			}, live),
		);
		return {
			sending: self.derive([sending], ([now]) => now),
			link: self.derive([link], ([now]) => now),
			judge: self.derive([judge], ([now]) => now),
			put: async ({ trace, part, body }) => {
				opened.value.queue.putSpans(trace, part, body);
				opened.value.tell();
				return null;
			},
			recorded: async ({ trace }, ctx) =>
				JSON.stringify(await opened.value.langfuse.run(trace, ctx.abortSignal ?? AbortSignal.timeout(60_000))),
			trial: async ({ names, traces }, ctx) => {
				const signal = ctx.abortSignal ?? AbortSignal.timeout(60_000);
				const found = await opened.value.langfuse.trial(names, traces, signal);
				return found.map((one) => ({ ...one, at: one.at as EpochMs }));
			},
			added: async ({ trace, again }, ctx) => {
				const run = await store.one({ trace }, ctx);
				if (run === null) return null;
				score(factScores(run, await usualFor(run.startedAt, ctx), again));
				return null;
			},
			rated: ({ trace }, ctx) => scored(trace, thumbScore, ctx),
			marked: ({ trace }, ctx) => scored(trace, markScore, ctx),
			found: ({ trace, kind, verdict, comment }, ctx) =>
				scored(trace, (run) => findingScore(run, kind, verdict, comment), ctx),
		};
	});
	// Held from the start, so what waits is sent before somebody opens the page.
	contribute(host, langfusePlugin.id("moving"), (part) => {
		part.get(Hub, {});
	});
}

/** The cost and wait only one of twenty runs passes, by the four weeks before `at`. */
export async function usualOf(
	store: Pick<Reference<typeof RunsStore>, "between">,
	at: number,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Usual> {
	return usualFrom(await store.between({ from: Math.max(0, at - USUAL_MS) as EpochMs, to: at as EpochMs }, ctx));
}
