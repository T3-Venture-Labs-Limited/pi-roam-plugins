// Every run, for the weekly run's agents: admitted for a chat's own worker, and answering only while that chat holds a
// `ReaderKind`, which the plugin makes in one place. Reads numbers and records, saves findings, files one note.

import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	allow,
	type Ctx,
	constant,
	deny,
	type EpochMs,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { givesTo, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { CatchUp } from "../catch-up.ts";
import { timeZone } from "../clock.ts";
import { ReaderKind } from "../contract.ts";
import { notifyPath, reportsDir, rulesFile } from "../env.ts";
import questions from "../evaluators/questions.json" with { type: "json" };
import { Hub, usualOf } from "../hub.ts";
import { masked } from "../masking.ts";
import { changeOf, costOf, difference, NO_CUTOFF, saidWrong, troublesOf, weekFrom, weekOf } from "../numbers.ts";
import { FINDINGS, Reader } from "../own.ts";
import { run as runProgram } from "../run.ts";
import { RunsStore, type StoredRun } from "../store.ts";
import { chosenOf } from "./choice.ts";
import { file, ReportError } from "./filing.ts";
import { type Observation, toldOf } from "./telling.ts";
import { trialOf } from "./trial.ts";

const LINE_WEEKS = 8;
const DAY = 24 * 60 * 60 * 1000;
/** When Langfuse's evaluators have been tried long enough, and on enough runs he rated. */
const TRIAL_MS = 28 * DAY;
const TRIAL_RUNS = 30;

const TRIAL_NAMES = questions.sets.flatMap(({ questions: all }) => all.map(({ id }) => `trial_${id}`));

export function serveReader(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Reader,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(RunsStore, {});
			const hub = self.get(Hub, {});
			const catchUp = self.get(CatchUp, {});
			const runtime = self.registry(ServerRuntime);
			const given = givesTo(self, session, { kind: "agent", session });
			const allowed = () => {
				const may = Object.values(given.value).some(
					({ kind, ticks }) => kind === ReaderKind.name && ticks.includes("use"),
				);
				if (!may) throw forbidden("langfuse: only the weekly run's place reads every run");
			};
			const known = async (trace: string, ctx: Ctx<PiRoamPrincipal>): Promise<StoredRun> => {
				const run = await store.one({ trace }, ctx);
				if (run === null) throw invalid("args", `langfuse: there is no run ${trace}`);
				return run;
			};
			/** The week `back` weeks ago: its runs with what went wrong. */
			const flagged = async (back: number, ctx: Ctx<PiRoamPrincipal>) => {
				const week = weekOf(Date.now(), timeZone(), back);
				const runs = await store.between({ from: week.from as EpochMs, to: week.to as EpochMs }, ctx);
				const usual = await usualOf(store, week.to, ctx);
				const { cutoff } = hub.judge.value;
				return { week, runs: runs.map((run) => ({ run, troubles: troublesOf(run, cutoff, usual) })) };
			};
			/** His own runs of that week the weekly run reads. */
			const choice = async (back: number, ctx: Ctx<PiRoamPrincipal>) => {
				const { week, runs } = await flagged(back, ctx);
				const own = runs
					.filter(({ run }) => run.by === "person")
					.map((one) => ({ ...one, trace: one.run.trace, rated: saidWrong(one.run) !== undefined }));
				return { week, chosen: chosenOf(own, week.from) };
			};
			const address = (run: StoredRun): string => {
				const at = runtime.value.listening();
				const port = at !== undefined && "port" in at ? at.port : 8799;
				const place = run.last === 0 ? "" : `/-/~c/${run.conversation}/~entry/${run.last}`;
				return `http://localhost:${port}/at/w/${run.session}${place}?app=pi.coding.app`;
			};
			return {
				week: async ({ back }, ctx) => {
					allowed();
					const now = Date.now();
					const zone = timeZone();
					const judge = hub.judge.value;
					const weeks = Array.from({ length: LINE_WEEKS }, (_, i) => weekOf(now, zone, back + i));
					const all = await store.between(
						{ from: weeks.at(-1)!.from as EpochMs, to: weeks[0]!.to as EpochMs },
						ctx,
					);
					const numbers = weeks.map(({ from, to }) =>
						weekFrom(
							all.filter(({ startedAt }) => startedAt >= from && startedAt < to),
							from,
							judge.cutoff,
						),
					);
					// Without a cut-off only what he marked would count: no share of anything, so none is told.
					const hidden = judge.cutoff === NO_CUTOFF;
					const none = { yes: 0, of: 0 };
					const shown = numbers.map((one) => (hidden ? { ...one, right: none, undone: none } : one));
					const [week, before] = [shown[0]!, shown[1]!];
					const { trouble, waiting, dropped } = hub.sending.value;
					const { running, left, archived } = catchUp.progress.value;
					const rated = (await store.between({ from: 0 as EpochMs, to: now as EpochMs }, ctx)).filter(
						(run) => saidWrong(run) !== undefined,
					);
					const trial = await hub
						.trial({ names: TRIAL_NAMES, traces: rated.map(({ trace }) => trace) }, ctx)
						.catch(() => undefined);
					const since = Math.min(...(trial ?? []).map(({ at }) => at));
					const rows = trialOf(trial ?? [], rated);
					return {
						from: dayOf(weeks[0]!.from, zone),
						to: dayOf(weeks[0]!.to - 1, zone),
						unfinished: now < weeks[0]!.to,
						week,
						before,
						change: judge.cutoff === NO_CUTOFF ? "none" : changeOf(week.right, before.right),
						difference: [...difference(week.right, before.right)],
						line: shown.map(({ from, right }) => ({ from: dayOf(from, zone), right })).reverse(),
						judge,
						missing: [
							...(hidden
								? [
										"Right first time can't be told yet: he has to mark more answers on the page Langfuse in Pi Roam.",
									]
								: []),
							...(trouble === "" ? [] : [`${trouble} ${waiting} pieces wait to be sent.`]),
							...(trial === undefined ? ["Langfuse couldn't be read just now."] : []),
							...(dropped === 0 ? [] : [`${dropped} pieces of runs were given up.`]),
							...(running ? [`${left} chats are still being read.`] : []),
							...(archived === 0 ? [] : [`${archived} archived chats can't be read; their runs are left out.`]),
							...(judge.trouble === "" ? [] : [`His replies aren't checked now: ${judge.trouble}`]),
							...(judge.stopped ? ["Checking his replies reached its $1 for the week."] : []),
						],
						rated: all
							.filter(({ startedAt, thumb }) => startedAt >= weeks[0]!.from && thumb !== "none")
							.map(({ trace, rating }) => ({ trace, rating })),
						trial: {
							since: Number.isFinite(since) ? dayOf(since, zone) : "",
							enough: now - since >= TRIAL_MS && Math.max(0, ...rows.map(({ runs }) => runs)) >= TRIAL_RUNS,
							rows,
						},
						rules: rulesFile(),
						reports: await earlier(reportsDir()),
					};
				},
				choose: async ({ back }, ctx) => {
					allowed();
					const { chosen } = await choice(back, ctx);
					return Promise.all(
						chosen.map(async ({ run: { run, troubles }, random, rate }) => ({
							trace: run.trace,
							random,
							rate,
							troubles,
							tool: run.stuck,
							kind: run.kind,
							chat: run.chat,
							project: run.project,
							at: new Date(run.startedAt).toLocaleString("en-GB", { timeZone: timeZone() }),
							ending: run.ending,
							saysDone: run.saysDone,
							calls: run.calls,
							errors: run.errors,
							cost: costOf(run),
							waitMs: run.waitMs,
							models: run.models.map(({ model }) => model),
							rating: run.rating,
							helpers: (await store.helpers({ trace: run.trace }, ctx)).map(({ trace }) => trace),
						})),
					);
				},
				tell: async ({ trace, piece, step }, ctx) => {
					allowed();
					await known(trace, ctx);
					const all = JSON.parse(await hub.recorded({ trace }, ctx)) as Observation[];
					const told = toldOf(all, step > 0 ? { step } : { piece });
					if (told === undefined)
						throw invalid(
							"args",
							"langfuse: Langfuse doesn't have this run: it is still on its way, or older than 90 days.",
						);
					return told;
				},
				find: async ({ trace, kind, says, why }, ctx) => {
					allowed();
					if (!(FINDINGS[kind] as readonly string[]).includes(says))
						throw invalid("args", `langfuse: ${kind} says one of ${FINDINGS[kind].join(", ")}`);
					await known(trace, ctx);
					return hub.found({ trace, kind, verdict: says, comment: masked(why) }, ctx);
				},
				report: async ({ back, lead, body }, ctx) => {
					allowed();
					const { week, chosen } = await choice(back, ctx);
					const traces = new Set(
						[...body.matchAll(/\(run:([0-9a-f]{32})\)/g), ...lead.matchAll(/\(run:([0-9a-f]{32})\)/g)].map(
							([, trace]) => trace!,
						),
					);
					const rate = chosen.filter((one) => one.rate).map(({ run }) => run.run);
					const addresses = new Map(rate.map((run) => [run.trace, address(run)]));
					for (const trace of traces) {
						const run = await store.one({ trace }, ctx);
						if (run !== null) addresses.set(trace, address(run));
					}
					const zone = timeZone();
					try {
						const name = await file({
							dir: reportsDir(),
							week: dayOf(week.from, zone),
							today: dayOf(Date.now(), zone),
							lead,
							body,
							address: (trace) => addresses.get(trace),
							rate: rate.map((run) => ({
								trace: run.trace,
								title: `${run.chat || "Chat"}, ${new Date(run.startedAt).toLocaleString("en-GB", { timeZone: zone, weekday: "long", hour: "2-digit", minute: "2-digit" })}`,
							})),
						});
						// On the laptop; the chat says it everywhere. Nobody there to see it is no failure of the report.
						await runProgram(
							notifyPath(),
							[
								"--app-name=Pi Roam",
								"--",
								"Your weekly agent report is ready",
								lead.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").slice(0, 300),
							],
							{
								signal: ctx.abortSignal ?? AbortSignal.timeout(5_000),
								timeoutMs: 5_000,
								cwd: homedir(),
							},
						).catch(() => {});
						return { file: name };
					} catch (error) {
						if (error instanceof ReportError) throw invalid("args", `langfuse: ${error.message}`);
						throw error;
					}
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("langfuse: a chat's own worker only"),
				),
		},
	);
}

/** `2026-12-21`, as his clock has it. */
const dayOf = (at: number, zone: string): string => new Date(at).toLocaleDateString("sv-SE", { timeZone: zone });

/** The reports there are, the newest first. */
async function earlier(dir: string): Promise<string[]> {
	const names = await readdir(dir).catch((): string[] => []);
	return names
		.filter((name) => /^Weekly Report - \d{4}-\d\d-\d\d\.md$/.test(name))
		.sort()
		.reverse()
		.slice(0, 8)
		.map((name) => join(dir, name));
}
