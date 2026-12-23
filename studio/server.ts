// The studio plugin on the server: the engine process with the facet's life, the studio kind, its settings and keys, and
// the workbench's HTTP API (`route.ts`). The engine asks this facet for a key or a subscription's token each time it needs
// one: a key comes from the owner's Secrets (the plugin superdao.secrets), a token from the sign-in Pi keeps
// (`sign-ins.ts`), and each goes to the engine for the request at hand and nowhere else.
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	allow,
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	event,
	forbidden,
	invalid,
	isChordError,
	type JsonValue,
	Locate,
	NOT_ASKED,
	nul,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginError,
	reportWarning,
	type Schema,
	type SessionId,
	type SignInId,
	str,
	union,
	unknown,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	givesTo,
	NEW_AGENTS,
	OneThing,
	ServerRuntime,
	serveSelections,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SignIns as PagesSignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { PluginSecrets } from "superdao-secrets/contract.server";
import {
	type JobEnded,
	JobEndedEntry,
	SignIns,
	type StudioConfig,
	StudioHere,
	StudioKind,
	type ToolReply,
} from "./contract.ts";
import type { EngineConfig, Finished, ImportReport } from "./core/src/protocol.ts";
import { ENGINE_BUILT } from "./engine-built.generated.ts";
import { type EngineCall, EngineDown, EngineProcess } from "./engine-process.ts";
import { checkAsker } from "./may-use.ts";
import { messages } from "./messages.ts";
import { API_PATH as API, channelKey, FOLDER, MEDIA_PATH, PROVIDER_KEYS, RecentSessions } from "./own.ts";
import { studioPlugin } from "./plugin.ts";
import { serveApi } from "./route.ts";
import { NO_SIGN_INS, SignInHolding } from "./sign-ins.ts";
import { StudioStore, serveStore } from "./store.ts";

/** The engine's bundle, built from `core/` (`npm run build`). */
const ENGINE = "./engine.generated.mjs"; // `ENGINE_BUILT` in this facet makes Pi reload it, and so the engine, after a build.

/**
 * What the studio's holders follow, one object for all: the engine's frames and why it doesn't run, which secrets there
 * are by name, and how the subscriptions stand.
 */
const StudioNews = studioPlugin.local("news", {
	version: 1,
	params: {},
	members: {
		frames: event(unknown() as Schema<JsonValue>),
		trouble: union([str(), nul()]),
		names: arr(str()),
		signIns: SignIns,
	},
});

/** What a studio's holder shows besides the frames. */
type News = {
	readonly trouble: string | null;
	readonly names: readonly string[];
	readonly signIns: SignIns;
};

/** What the news reaches: each live `StudioNews`. */
type Hearer = { readonly frame: (frame: unknown) => void; readonly news: (news: News) => void };

export default defineFacet((host) => {
	const hearers = new Set<Hearer>();
	let news: News = { trouble: null, names: [], signIns: NO_SIGN_INS };
	const tell = (change: Partial<News>) => {
		// Nothing new is told to nobody: an object whose last holder just left takes no more values.
		if (Object.entries(change).every(([field, value]) => news[field as keyof News] === value)) return;
		news = { ...news, ...change };
		for (const hearer of hearers) hearer.news(news);
	};
	/** Open pages read again which models there are: a key or a sign-in came or went. */
	const modelsChanged = () => {
		for (const hearer of hearers) hearer.frame({ event: "models", data: null });
	};
	/** Looks which secrets there are and how the sign-ins stand, while the facet runs. */
	let look: (() => Promise<void>) | undefined;
	/** Each sign-in's media address, as `media` answered it. */
	const media = new Map<SignInId, { readonly url: string; readonly until: number }>();
	/** The engine while the facet runs: one process, ended before a reload's successor starts its own. */
	const engine = lateEngine();
	serveStore(host);
	serveSelections(host, [RecentSessions]);
	host.serve(StudioNews, (_params, self) => {
		const frames = self.events<JsonValue>();
		const now = self.writable<News>(news);
		self.open(
			async () => {
				now.set(news);
				/** Its last holder may leave while it is told: then the next object starts from the news as they are. */
				const unlessEnded = (tell: () => void) => {
					try {
						tell();
					} catch (error) {
						if (!isChordError(error, "released")) throw error;
					}
				};
				const hearer: Hearer = {
					frame: (frame) => unlessEnded(() => frames.emit(frame as JsonValue)),
					news: (next) => unlessEnded(() => now.set(next)),
				};
				hearers.add(hearer);
				return hearer;
			},
			(hearer) => void hearers.delete(hearer),
		);
		return {
			frames,
			trouble: self.derive([now], ([value]) => value.trouble),
			names: self.derive([now], ([value]) => [...value.names]),
			signIns: self.derive([now], ([value]) => value.signIns),
		};
	});
	host.serve(
		StudioHere,
		(_params, _principal, _admitted, self) => {
			const one = self.get(OneThing, { kind: StudioKind.name });
			const things = self.get(Things, {});
			const pi = self.writable("" as WorkspaceId);
			self.open(
				async (ctx) => pi.set(await things.pi({}, ctx)),
				() => {},
			);
			return { studio: one.thing, pi: self.derive([pi], ([id]) => id) };
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("studio: for people")) },
	);
	contribute(host, studioPlugin.id("engine"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(StudioStore, {});
		const agents = givesTo(self, PI_WORKSPACE, NEW_AGENTS);
		const signIns = self.writable<SignIns>(NO_SIGN_INS);
		const holding = self.open(
			async (context) => new SignInHolding(runtime.value.host, signIns, context),
			(open) => open.release(),
		);
		self.on(agents, ({ value }) => holding.value.sync(value));
		self.on(signIns, ({ value }) => {
			engine.now()?.setSignIns(value);
			tell({ signIns: value });
			modelsChanged();
		});
		/** The names in Secrets, read once for what asks at the same moment (a list of models asks for each provider). */
		let names: { readonly at: number; readonly said: Promise<readonly string[]> } | undefined;
		const secretNames = (): Promise<readonly string[]> => {
			if (names === undefined || Date.now() - names.at > NAMES_MS) {
				names = {
					at: Date.now(),
					said: asServer(async (ctx) => (await ctx.get(PluginSecrets, {})).names({}, ctx)),
				};
			}
			return names.said;
		};
		const lookForKeys = async () => {
			names = undefined;
			const found = await secretNames().catch((error: unknown) => {
				reportWarning(`studio: the secrets can't be listed: ${String(error)}`, BACKGROUND_CONTEXT);
				return [];
			});
			if (found.join() === news.names.join()) return;
			tell({ names: found });
			modelsChanged();
		};
		const row = self.liveQuery(store.rows.all, {}, { first: 1 });
		/** Runs `fn` as the server, for what the engine asks outside any call. */
		const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
			runtime.value.host.root(fn, BACKGROUND_CONTEXT);
		self.open(
			async () => {
				const { dataDir } = runtime.value;
				const process = new EngineProcess(
					pluginFile(ENGINE),
					join(dataDir, "plugin-data", studioPlugin.name),
					{
						key: async (ref) => {
							if (!(await secretNames()).includes(ref)) return undefined;
							return asServer(
								async (ctx) => (await (await ctx.get(PluginSecrets, {})).read({ name: ref }, ctx)).value,
							);
						},
						has: async (ref) => (await secretNames()).includes(ref),
						token: (service) => asServer((ctx) => holding.value.token(service, ctx)),
						frame: (frame) => {
							for (const hearer of hearers) hearer.frame(frame);
						},
						finished: (finished) => asServer((ctx) => told(finished, ctx)),
						trouble: (text) => tell({ trouble: text }),
						log: (text) => reportWarning(`studio: ${text}`, BACKGROUND_CONTEXT),
					},
					{ STUDIO_BUILT: ENGINE_BUILT },
				);
				process.configure(engineConfig(row.value.rows[0]?.config ?? {}));
				process.setSignIns(signIns.value);
				engine.set(process);
				look = async () => void (await Promise.all([lookForKeys(), holding.value.refresh()]));
				void lookForKeys();
				process.startIfUsed();
				return process;
			},
			async (process) => {
				look = undefined;
				engine.set(undefined);
				await process.stop();
			},
		);
		self.on(self.get(PluginSecrets, {}).revision, () => lookForKeys());
		self.on(row, async ({ value }) => engine.now()?.configure(engineConfig(value.rows[0]?.config ?? {})));
	});
	serveApi(host, engine);
	thingServer(host, StudioKind, {
		implement: ({ thing, caller, self }) => {
			const news = self.get(StudioNews, {});
			const store = self.get(StudioStore, {});
			const signIns = self.get(PagesSignIns, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.rows.all, {}, { first: 1 });
			/** The session whose agents call; a tool member is given to agents only. */
			const session = (): SessionId => {
				if (caller.kind !== "agent") throw invalid("args", "studio: a tool is called by a session's agents");
				return caller.session;
			};
			/** The ohmydsh library on this machine. */
			const from = () => join(runtime.value.home, ".dsh", "studio");
			return {
				frames: () => news.frames,
				trouble: () => news.trouble,
				signIns: () => news.signIns,
				request: async ({ method: how, path, body }, ctx) => {
					// The path is the page's: resolved, it stays within the API.
					const url = new URL(`${API}${path}`, "http://studio");
					if (!url.pathname.startsWith(`${API}/`)) throw invalid("args", "studio: no such path");
					if (url.pathname === `${API}/settings` && how !== "GET")
						throw invalid("args", "studio: see the settings");
					const said = await engine.whole({
						method: how,
						path: `${url.pathname}${url.search}`,
						headers: {
							...(body === undefined ? {} : { "content-type": "application/json" }),
							...(await filedUnder(how, url.pathname, body, ctx)),
						},
						...(body === undefined ? {} : { body }),
						signal: ctx.abortSignal,
					});
					return { status: said.status, body: said.body.toString("utf8") };
				},
				media: async ({ again }, ctx) => {
					const signIn = signInOf(ctx.principal);
					const kept = media.get(signIn);
					// One address for a sign-in's pages, so its browser keeps what it loaded.
					if (kept !== undefined && kept.until > Date.now() && !again) return { url: kept.url };
					const { url } = await signIns.urlToken({ signIn, path: MEDIA_PATH, lasts: "day" }, ctx);
					for (const [key, { until }] of media) if (until < Date.now()) media.delete(key);
					media.set(signIn, { url, until: Date.now() + MEDIA_MS });
					return { url };
				},
				sign: async ({ path }, ctx) =>
					signIns.urlToken({ signIn: signInOf(ctx.principal), path: `${API}${path}` }, ctx),
				config: () => self.derive([row], ([{ rows }]) => rows[0]?.config ?? NO_CONFIG),
				keys: () =>
					self.derive([row, news.names], ([{ rows }, names]) =>
						[...PROVIDER_KEYS, ...(rows[0]?.config.channels ?? []).map(({ id }) => channelKey(id))].filter(
							(ref) => names.includes(ref),
						),
					),
				configure: ({ patch }, ctx) => store.patch({ studio: thing, patch }, ctx),
				lookAgain: async () => {
					await look?.();
					return null;
				},
				importPreview: async (_args, ctx) => {
					const path = `/internal/import?from=${encodeURIComponent(from())}`;
					const said = await engine.json({ method: "GET", path, signal: ctx.abortSignal });
					if (said.status === 404) return null;
					return {
						from: from(),
						...(ok(said) as Pick<ImportReport, "source"> & { here: ImportReport["before"] }),
					};
				},
				importLibrary: async (_args, ctx) =>
					ok(await engine.json(post("/internal/import", { from: from() }, ctx))) as ImportReport,
				callTool: async ({ name, args, staged, conversation, asker }, ctx) => {
					await checkAsker(thing, session(), asker, ctx);
					const body = {
						name,
						args,
						staged,
						conversation,
						session: session(),
						place: await placeOf(session(), ctx),
					};
					const reply = ok(await engine.json(post("/internal/tool", body, ctx))) as Omit<ToolReply, "folder">;
					const config = row.value.rows[0]?.config ?? NO_CONFIG;
					return { ...reply, folder: config.saveToFolder === false ? null : (config.folder ?? FOLDER) };
				},
				stage: async ({ file, chunk }, ctx) => {
					const id = file ?? (ok(await engine.json(post("/internal/stage", undefined, ctx))) as { id: string }).id;
					ok(
						await engine.json({
							method: "POST",
							path: `/internal/stage/${id}`,
							body: chunk,
							signal: ctx.abortSignal,
						}),
					);
					return { file: id };
				},
				readAsset: async ({ asset, preview, offset, length, asker }, ctx) => {
					await checkAsker(thing, session(), asker, ctx);
					const path = `${API}/assets/${encodeURIComponent(asset)}/${preview ? "thumb?w=1024" : "file"}`;
					const said = await engine.whole({
						method: "GET",
						path,
						headers: { range: `bytes=${offset}-${offset + length - 1}` },
						signal: ctx.abortSignal,
					});
					const size = Number(/\/(\d+)$/.exec(said.headers["content-range"] ?? "")?.[1]);
					if (said.status !== 206 || !Number.isSafeInteger(size)) {
						throw invalid("args", `studio: asset ${asset} has no such bytes`);
					}
					return { mime: said.headers["content-type"] ?? "application/octet-stream", size, data: said.body };
				},
				saved: async (args, ctx) => {
					ok(await engine.json(post("/internal/saved", args, ctx)));
					return null;
				},
				collect: async ({ file, tool, asker, ...about }, ctx) => {
					await checkAsker(thing, session(), asker, ctx);
					const body = {
						staged: file,
						name: tool,
						session: session(),
						place: await placeOf(session(), ctx),
						...about,
					};
					return ok(await engine.json(post("/internal/collect", body, ctx))) as { outcome: string };
				},
			};
		},
		/** Its settings go with it; the keys are the owner's and stay. */
		deleted: async (studio, ctx) => {
			await (await ctx.get(StudioStore, {})).remove({ studio }, ctx);
		},
	});
});

const NO_CONFIG: StudioConfig = {};

/** How long a list of the secrets' names answers those who ask together. */
const NAMES_MS = 1000;

/** How long a media address is handed out: well within the day it lasts, so none dies on an open page of the day. */
const MEDIA_MS = 12 * 3600 * 1000;

/** The sign-in `principal` came with; refused for one that has none (an address signs in as a sign-in). */
function signInOf(principal: PiRoamPrincipal | undefined): SignInId {
	if (principal?.kind === "person" && principal.signIn !== undefined) return principal.signIn;
	throw forbidden("studio: this needs a person's sign-in", { message: messages.message("noSignIn") });
}

/** The root what is made in `session` is filed under: the place it is in, for a caller who may see the session. */
async function placeOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	try {
		const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
		const place = located.value.kind === "ready" ? located.value.path.at(-2)?.workspace : undefined;
		return place === undefined ? undefined : `pi:${place}`;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/**
 * What the engine is told beside a request that files what it makes under a session: that the caller sees that session,
 * and its place. Without it the engine knows no such session.
 */
async function filedUnder(
	how: string,
	path: string,
	body: string | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Record<string, string>> {
	if (how !== "POST" || body === undefined || (path !== `${API}/jobs` && path !== `${API}/estimate`)) return {};
	let session: unknown;
	try {
		session = (JSON.parse(body) as { readonly sessionId?: unknown } | null)?.sessionId;
	} catch {
		return {}; // the engine says what is wrong with it
	}
	if (typeof session !== "string" || !UUID.test(session)) return {};
	const place = await placeOf(session as SessionId, ctx);
	return place === undefined ? {} : { "x-studio-session": session, "x-studio-place": place };
}

/** The form of this Pi's ids. */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The settings as the engine takes them: the services as its channels, each naming its key. */
function engineConfig({ channels, ...config }: StudioConfig): EngineConfig {
	return {
		...(config as EngineConfig),
		openaiCompatChannels: (channels ?? []).map(({ id, label, baseURL, models }) => ({
			id,
			label,
			keyRef: channelKey(id),
			baseURL,
			model: models[0] ?? "",
			models,
		})),
	};
}

/** A JSON call of the engine's own routes, cut with `ctx`. */
function post(path: string, body: unknown, ctx: Ctx<PiRoamPrincipal>): EngineCall {
	return {
		method: "POST",
		path,
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body ?? {}),
		signal: ctx.abortSignal,
	};
}

/** The value of an answer; its refusal thrown in the engine's words, which name no secret. */
function ok({ status, value }: { readonly status: number; readonly value: unknown }): unknown {
	if (status < 300) return value;
	const said = value as { readonly error?: string; readonly message?: string };
	throw new PluginError(
		studioPlugin.id("refused"),
		said.message ?? said.error ?? `studio: the engine answered ${status}`,
	);
}

/** Tells session `finished.session` that its job ended, once however often it is said (`requestId`: the job). */
async function told(finished: Finished, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { jobId, state, op, assets, text, conversation } = finished;
	const data: JobEnded = { job: jobId, state, op, assets: assets.map(({ id, kind }) => ({ id, kind })) };
	const control = await ctx.get(SessionControl, { session: finished.session as SessionId });
	try {
		await control.send(
			{
				...(conversation === undefined ? {} : { conversation: conversation as ConversationKey }),
				text,
				author: { kind: "plugin", plugin: studioPlugin.name, name: "Studio" },
				entry: { kind: JobEndedEntry.kind, data },
				requestId: jobId,
				whenBusy: "steer",
			},
			ctx,
		);
	} finally {
		control.release();
	}
}

/** The engine of the moment, for what is served before it starts and between two of them. */
export type LateEngine = Pick<EngineProcess, "request" | "whole" | "json">;

function lateEngine(): LateEngine & { set(engine: EngineProcess | undefined): void; now(): EngineProcess | undefined } {
	let engine: EngineProcess | undefined;
	const there = () => {
		if (engine === undefined) throw new EngineDown("studio: the engine is starting");
		return engine;
	};
	return {
		set: (next) => {
			engine = next;
		},
		now: () => engine,
		request: async (call) => there().request(call),
		whole: async (call) => there().whole(call),
		json: async (call) => there().json(call),
	};
}
