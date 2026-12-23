// Hands over what closed chats still hold: a chat's worker hands its runs over only while it runs, and a chat nobody opens
// would never be. After each start of the server the live chats that did something since they were last handed over whole
// are opened, two at a time, each until it says it is done. The first time that is every chat: the import. From
// `pi.backup`'s catch-up. An archived chat has no worker: it is counted and left out.

import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { freemem } from "node:os";
import { join } from "node:path";
import {
	bool,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	int,
	isChordError,
	method,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SelectionList,
	type SessionId,
	SessionId as SessionIdSchema,
	sessionOf,
	sleep,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionStart } from "@earendil-works/pi-roam/v1/sessions";
import { Chats, Pages, Projects } from "./contract.ts";
import { firstMs } from "./env.ts";
import { langfusePlugin } from "./plugin.ts";
import { eachOf } from "./run.ts";
import { RunsStore } from "./store.ts";

export const AT_ONCE = 2;
/** How long one chat gets. */
const CHAT_MS = 3 * 60_000;
/** A chat's worker stays for minutes after its work: so many opened here may be there at once. */
export const ALIVE = 4;
/** One that stays longer is somebody's who opened it meanwhile. */
const ALIVE_MS = 8 * 60_000;
const LOOK_MS = 1_000;
/** Below this much free memory no further chat is opened: Pi Roam was stopped twice when it ran out. */
const FREE_MIN = 2.5 * 1024 ** 3;
const FREE_WAIT_MS = 30_000;
const FAILED_AGAIN_MS = 30 * 60_000;

export const CatchUp = langfusePlugin.local("catch-up", {
	version: 1,
	params: {},
	members: {
		/** `archived`: chats that did something, never handed over, and can't be opened. */
		progress: obj({ running: bool(), chats: int(), left: int(), archived: int() }),
		/** Chat `session` handed over everything it has. */
		settled: method(obj({ session: SessionIdSchema })),
	},
});

export function serveCatchUp(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [Chats, Pages, Projects]);
	host.serve(CatchUp, (_params, self) => {
		const store = self.get(RunsStore, {});
		const runtime = self.registry(ServerRuntime);
		const state = self.writable({ running: false, chats: 0, left: 0, archived: 0 });
		const waits = new Map<SessionId, () => void>();
		/** The chats opened here whose workers may still be there, and since when. */
		const opened = new Map<SessionId, number>();
		/** Waits until another chat may be opened: few enough are there, and memory is left. */
		const room = async (root: Ctx<PiRoamPrincipal>) => {
			for (;;) {
				for (const [session, since] of opened)
					if (
						(!waits.has(session) && runtime.value.currentWorker(session) === undefined) ||
						Date.now() - since > ALIVE_MS
					)
						opened.delete(session);
				if (opened.size < ALIVE) {
					if (freeMemory() >= FREE_MIN) return;
					await sleep(FREE_WAIT_MS, root);
				} else await sleep(LOOK_MS, root);
			}
		};
		/** Opens chat `session` until it is handed over; whether it was. */
		const open = async (session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<boolean> => {
			const bounded = withAbortSignal(AbortSignal.timeout(CHAT_MS), root);
			const done = new Promise<void>((resolve) => waits.set(session, resolve));
			try {
				await runtime.value.host.root(async (held) => {
					await held.get(SessionStart, { session });
					await Promise.race([done, aborted(bounded)]);
				}, bounded);
				return true;
			} catch (error) {
				if (root.abortSignal?.aborted === true) throw error;
				// Archived or removed meanwhile, or at work longer than it gets: it is asked again later.
				if (!isChordError(error, "forbidden") && bounded.abortSignal?.aborted !== true)
					reportError("langfuse: a chat wasn't handed over", new Error(String(error).slice(0, 200)), root);
				return false;
			} finally {
				waits.delete(session);
			}
		};
		const pass = async (root: Ctx<PiRoamPrincipal>): Promise<boolean> => {
			const chats = await liveChats(root);
			const at = new Map(
				(await store.settledAt({ sessions: chats.map(({ session }) => session) }, root)).map((row) => [
					row.session,
					row.at,
				]),
			);
			const due = chats
				.filter(({ session, touchedAt }) => (at.get(session) ?? 0) < touchedAt)
				.map(({ session }) => session);
			const archived = await archivedChats(root);
			state.set({ running: due.length > 0, chats: due.length, left: due.length, archived });
			let failed = false;
			await eachOf(due, AT_ONCE, async (session) => {
				await room(root);
				opened.set(session, Date.now());
				if (!(await open(session, root))) failed = true;
				state.set({ ...state.value, left: state.value.left - 1 });
			});
			root.abortSignal?.throwIfAborted();
			state.set({ ...state.value, running: false, chats: 0, left: 0 });
			return !failed;
		};
		/** The archived chats that were never handed over: a chat's worker keeps its folder. */
		const archivedChats = async (root: Ctx<PiRoamPrincipal>): Promise<number> => {
			const folders = await readdir(join(runtime.value.dataDir, "workers")).catch((): string[] => []);
			const sessions = folders.filter((name) => /^[0-9a-f-]{36}$/.test(name)) as (SessionId & WorkspaceId)[];
			const known = new Set((await store.settledAt({ sessions }, root)).map(({ session }) => session));
			const workspaces = sessions.filter((session) => !known.has(session));
			if (workspaces.length === 0) return 0;
			const things = await root.get(Things, {});
			return (await things.archivedOf({ workspaces }, root)).filter(({ archived }) => archived).length;
		};
		self.onLive((live) =>
			runtime.value.host.root(async (root) => {
				await sleep(firstMs(), root);
				for (;;) {
					try {
						if (await pass(root)) return;
					} catch (error) {
						if (root.abortSignal?.aborted === true) throw error;
						state.set({ ...state.value, running: false, chats: 0, left: 0 });
						reportError("langfuse: catching up", error, root);
					}
					await sleep(FAILED_AGAIN_MS, root);
				}
			}, live),
		);
		return {
			progress: self.derive([state], ([now]) => now),
			settled: async ({ session }, ctx) => {
				await store.settle({ session }, ctx);
				waits.get(session)?.();
				return null;
			},
		};
	});
	contribute(host, langfusePlugin.id("catching-up"), (part) => {
		part.get(CatchUp, {});
	});
}

/** What is left for Pi Roam: its service has a limit of its own, below the laptop's. */
const freeMemory = (): number => Math.min(freemem(), process.availableMemory() + cachedFiles());

/** What files take of the service's memory: the system gives that back when somebody needs it, though it counts as used. */
function cachedFiles(): number {
	try {
		const own = /^0::(.*)$/m.exec(readFileSync("/proc/self/cgroup", "utf8"))?.[1] ?? "";
		const stat = readFileSync(join("/sys/fs/cgroup", own, "memory.stat"), "utf8");
		return (
			Number(/^inactive_file (\d+)$/m.exec(stat)?.[1] ?? 0) + Number(/^active_file (\d+)$/m.exec(stat)?.[1] ?? 0)
		);
	} catch {
		// No such service here: what is free is all there is to say.
		return 0;
	}
}

const aborted = (context: Context): Promise<never> =>
	new Promise((_resolve, reject) => {
		const signal = context.abortSignal;
		if (signal?.aborted === true) reject(signal.reason);
		signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
	});

/** Every live chat, with when something last happened in it. */
export const liveChats = async (root: Ctx<PiRoamPrincipal>) =>
	(await rowsOf(Chats.name, root)).map(({ row, touchedAt }) => ({
		session: sessionOf(row as WorkspaceId),
		touchedAt,
	}));

/** Every row of `selection`, a list of the whole Pi. */
export async function rowsOf(selection: typeof Chats.name | typeof Projects.name, root: Ctx<PiRoamPrincipal>) {
	const live = await listed(selection, root);
	// A list has a window only while it is followed.
	const followed = await live.list.watch(root);
	followed.start(async () => {});
	try {
		while (live.list.value.moreAfter) await live.more(root);
		return live.list.value.rows;
	} finally {
		await followed.stop();
		live.release();
	}
}

/** The list; while the plugin loads its Selection may not be registered yet, for a moment. */
async function listed(selection: typeof Chats.name | typeof Projects.name, root: Ctx<PiRoamPrincipal>) {
	for (;;) {
		try {
			return await root.get(SelectionList, {
				screen: langfusePlugin.id("catch-up"),
				selection,
				workspace: PI_WORKSPACE,
			});
		} catch (error) {
			if (!isChordError(error, "forbidden")) throw error;
			await sleep(50, root);
		}
	}
}
