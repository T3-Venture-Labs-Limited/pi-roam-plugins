// The plugin on the server: what chats hand over, the queue to Langfuse, and the owner's page and figures.

import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	type EpochMs,
	type FacetHost,
	idOf,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	admitOwner,
	givesTo,
	makeThing,
	OneThing,
	ServerRuntime,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { CatchUp, serveCatchUp } from "./catch-up.ts";
import { timeZone } from "./clock.ts";
import { HealthPage, NAME, OLD_NAME, RECORD_SWITCHES, ReaderKind, RecordKind } from "./contract.ts";
import { Hub, serveHub, usualOf } from "./hub.ts";
import { changeOf, costOf, daysOf, NO_CUTOFF, troublesOf, weekFrom, weekOf } from "./numbers.ts";
import { type AnswerFigures, type ListedRun, OwnAnswer, OwnHealth, type Rating, RunFeed } from "./own.ts";
import { langfusePlugin } from "./plugin.ts";
import { RunsStore, type StoredRun, serveRunsStore } from "./store.ts";
import { servePlace } from "./weekly/place.ts";
import { serveReader } from "./weekly/reader.ts";

/** The switch, a value per thing. */
const Switches = langfusePlugin.thingValue(RecordKind, "switches", switchesValue(RECORD_SWITCHES));

const LINE_WEEKS = 8;
const LISTED_MAX = 200;

export default defineFacet((host) => {
	const there = { implement: () => ({ ready: () => constant<boolean>(true) }) };
	thingServer(host, HealthPage, there);
	thingServer(host, ReaderKind, there);
	serveToolSwitches(host, RecordKind, RECORD_SWITCHES, Switches);
	serveRunsStore(host);
	serveHub(host);
	serveCatchUp(host);
	servePage(host);
	serveFeed(host);
	serveAnswers(host);
	serveHealth(host);
	serveReader(host);
	servePlace(host);
});

/** Makes the page once, at the top. */
function servePage(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, langfusePlugin.id("making-page"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive((live) =>
			runtime.value.host.root(async (root) => {
				try {
					const things = await root.get(Things, {});
					const by = { kind: "plugin", plugin: langfusePlugin.name } as const;
					const { thing: page } = await makeThing(
						things,
						HealthPage,
						{ workspace: await things.pi({}, root), name: NAME, input: {}, key: "health", by },
						root,
					);
					// Made under the old name: called anew, unless he named it himself.
					const { thing: record } = await root.get(OneThing, { kind: RecordKind.name });
					const kept = await until(record, (id) => id !== "", withAbortSignal(AbortSignal.timeout(30_000), root));
					for (const thing of [page, kept as ThingId])
						if ((await things.nameOf({ thing }, root)) === OLD_NAME)
							await things.rename({ thing, name: NAME }, root);
				} catch (error) {
					if (root.abortSignal?.aborted === true) throw error;
					reportError("langfuse: making the page", error, root);
				}
			}, live),
		);
	});
}

function serveFeed(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RunFeed,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(RunsStore, {});
			const hub = self.get(Hub, {});
			const catchUp = self.get(CatchUp, {});
			const runtime = self.registry(ServerRuntime);
			const given = givesTo(self, session, { kind: "agent", session });
			/** Whether the runs here are recorded: the nearest switch says; without one they are not. */
			const on = async (ctx: Ctx<PiRoamPrincipal>): Promise<boolean> => {
				const [nearest] = Object.entries(given.value)
					.filter(([, { kind, ticks }]) => kind === RecordKind.name && ticks.includes("use"))
					.sort(([, one], [, other]) => one.depth - other.depth);
				if (nearest === undefined) return false;
				const [id, { kind, implements: all }] = nearest;
				const thing = idOf(RecordKind, { thing: id as ThingId, kind, implements: all });
				if (thing === undefined) return false;
				const held = await ctx.get(RecordKind.contract, { workspace: session, thing });
				const off: readonly string[] = withTicks(held, "read")?.disabled.value ?? RECORD_SWITCHES;
				return !off.includes("record");
			};
			return {
				about: async ({ conversation }, ctx) => {
					const place = await runtime.value.host.root((root) => namesOf(session, root), ctx);
					return {
						...(await store.left({ session, conversation }, ctx)),
						on: await on(ctx),
						since: await store.since({}, ctx),
						...place,
					};
				},
				runAt: ({ conversation, at }, ctx) => store.runAt({ session, conversation, at }, ctx),
				put: (piece, ctx) => hub.put(piece, ctx),
				done: async ({ run, counted, before, replyTo }, ctx) => {
					const { chat, project } = await runtime.value.host.root((root) => namesOf(session, root), ctx);
					const bookmark = { through: run.last, from: run.first, counted, before };
					const kept = await store.add({ session, chat, project, run, bookmark, replyTo }, ctx);
					await hub.added({ trace: run.trace, again: kept === "again" }, ctx);
					return null;
				},
				left: ({ conversation, ...bookmark }, ctx) =>
					store.leave({ session, conversation, bookmark: { ...bookmark, before: bookmark.counted } }, ctx),
				settled: (_args, ctx) => catchUp.settled({ session }, ctx),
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

/** The chat's name and its project's. */
async function namesOf(session: SessionId, root: Ctx<PiRoamPrincipal>) {
	const name = async (workspace: WorkspaceId) => {
		try {
			const held = await root.get(Workspace, { workspace });
			try {
				return { name: held.info.value.name, parent: held.info.value.parent };
			} finally {
				held.release();
			}
		} catch (error) {
			if (isChordError(error, "forbidden")) return undefined;
			throw error;
		}
	};
	const chat = await name(session as unknown as WorkspaceId);
	const project = chat?.parent === undefined || chat.parent === null ? undefined : await name(chat.parent);
	// Pi itself is no project.
	return { chat: chat?.name ?? "", project: project?.parent ? project.name : "" };
}

const speedOf = (models: StoredRun["models"]): number => {
	const ms = models.reduce((all, { timedMs }) => all + timedMs, 0);
	return ms === 0 ? 0 : models.reduce((all, { timedTokens }) => all + timedTokens, 0) / (ms / 1000);
};

function serveAnswers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		OwnAnswer,
		({ at, key }, _principal, _admitted, self) => {
			const store = self.get(RunsStore, {});
			const hub = self.get(Hub, {});
			const runtime = self.registry(ServerRuntime);
			const figures = self.writable<AnswerFigures | null>(null);
			const look = async (ctx: Ctx<PiRoamPrincipal>) => {
				const found = await store.answers({ at: at as EpochMs, key }, ctx);
				const [run] = found;
				// Two that can't be told apart: neither.
				if (run === undefined || found.length > 1) return figures.set(null);
				const helpers = await store.helpers({ trace: run.trace }, ctx);
				const all = [run, ...helpers];
				figures.set({
					trace: run.trace,
					waitMs: run.waitMs,
					speed: speedOf(run.models),
					cost: all.reduce((sum, each) => sum + costOf(each), 0),
					parts: run.models.map(({ model, replies, cost }) => ({ model, replies, cost })),
					helpers: { runs: helpers.length, cost: helpers.reduce((sum, each) => sum + costOf(each), 0) },
					calls: run.calls,
					failed: run.errors.reduce((sum, { count }) => sum + count, 0),
					tookMs: Math.max(0, run.endedAt - run.startedAt),
					rating: run.rating,
				});
			};
			self.onLive((live) =>
				runtime.value.host.root(async (root) => {
					const watch = await store.revision.watch(root);
					try {
						watch.start(async () => look(root));
						await look(root);
						await new Promise<void>((resolve) =>
							root.abortSignal?.addEventListener("abort", () => resolve(), { once: true }),
						);
					} finally {
						await watch.stop();
					}
				}, live),
			);
			return {
				figures: self.derive([figures], ([now]) => now),
				rate: async (rating, ctx) => {
					const trace = figures.value?.trace;
					if (trace === undefined) throw invalid("args", "langfuse: no run is known for this answer");
					await store.rate({ trace, rating }, ctx);
					return hub.rated({ trace }, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);
}

const NO_RATING: Rating = { thumb: "none", reasons: [], note: "" };

function serveHealth(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		OwnHealth,
		(_params, _principal, _admitted, self) => {
			const store = self.get(RunsStore, {});
			const hub = self.get(Hub, {});
			const catchUp = self.get(CatchUp, {});
			return {
				revision: store.revision,
				sending: hub.sending,
				importing: catchUp.progress,
				link: hub.link,
				judge: hub.judge,
				week: async ({ back }, ctx) => {
					const now = Date.now();
					const zone = timeZone();
					const { cutoff } = hub.judge.value;
					const weeks = Array.from({ length: LINE_WEEKS }, (_, i) => weekOf(now, zone, back + i));
					const all = await store.between(
						{ from: weeks.at(-1)!.from as EpochMs, to: weeks[0]!.to as EpochMs },
						ctx,
					);
					const runsOf = ({ from, to }: { readonly from: number; readonly to: number }) =>
						all.filter(({ startedAt }) => startedAt >= from && startedAt < to);
					const numbers = weeks.map((week) => weekFrom(runsOf(week), week.from, cutoff));
					const usual = await usualOf(store, weeks[0]!.to, ctx);
					const own = runsOf(weeks[0]!).map((run) => ({ run, troubles: troublesOf(run, cutoff, usual) }));
					const starts = daysOf(weeks[0]!.from, zone);
					const days = starts.map((from, i) => {
						const all = own.filter(
							({ run }) => run.startedAt >= from && run.startedAt < (starts[i + 1] ?? weeks[0]!.to),
						);
						return {
							from: from as EpochMs,
							runs: all.length,
							wrong: all.filter(({ troubles }) => troubles.length > 0).length,
							cost: all.reduce((sum, { run }) => sum + costOf(run), 0),
						};
					});
					const runs = own
						.filter(({ troubles }) => troubles.length > 0)
						.sort((a, b) => b.run.startedAt - a.run.startedAt)
						.slice(0, LISTED_MAX)
						.map(
							({ run, troubles }): ListedRun => ({
								trace: run.trace,
								session: run.session,
								conversation: run.conversation,
								chat: run.chat,
								project: run.project,
								at: run.startedAt,
								answerEntry: run.last,
								cost: costOf(run),
								troubles,
								tool: run.stuck,
								kind: run.kind,
								rating: run.rating ?? NO_RATING,
							}),
						);
					const [week, before] = [numbers[0]!, numbers[1]!];
					return {
						week,
						before,
						days,
						change: cutoff === NO_CUTOFF ? "none" : changeOf(week.right, before.right),
						line: numbers.map(({ from, right }) => ({ from, right })).reverse(),
						runs,
					};
				},
				rate: async ({ trace, rating }, ctx) => {
					await store.rate({ trace, rating }, ctx);
					return hub.rated({ trace }, ctx);
				},
				cards: async (_args, ctx) =>
					(await store.cards({}, ctx)).map(({ trace, text: { request, answer, next } }) => ({
						trace,
						request,
						answer,
						next,
					})),
				mark: async ({ trace, wrong }, ctx) => {
					await store.mark({ trace, wrong }, ctx);
					return hub.marked({ trace }, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);
}
