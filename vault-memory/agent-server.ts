// The memory for a chat's agents on the server (`VaultAgent`): held by the chat's own worker only. Each request is decided
// here, not on the worker: the switches in effect for the chat (the nearest thing its agents hold with Use), and whether
// the people it works for are owners (`access.ts`).

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	allow,
	arr,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	type FacetHost,
	forbidden,
	idOf,
	method,
	nul,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	str,
	type ThingId,
	union,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { givesTo, OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { answers, asksThemselves } from "./access.ts";
import { VAULT_SWITCHES, type VaultSwitch, VaultToolsKind } from "./contract.ts";
import { DeskHost } from "./desk-server.ts";
import { Indexer } from "./indexer.ts";
import { type AskedBy, type Folder, Looked, Told, VaultAgent } from "./own.ts";
import { vaultPlugin } from "./plugin.ts";
import { forget, type Hands, remember } from "./remembering.ts";
import { Vault } from "./vault.ts";

const Folders = arr(str());

/** The notes, Jev and the index, one for the Pi's life; it checks no caller. */
export const VaultHost = vaultPlugin.local("host", {
	version: 1,
	params: {},
	members: {
		tell: method(
			obj({ folders: Folders, said: union([obj({ text: str(), before: str() }), nul()]), had: arr(str()) }),
			Told,
		),
		look: method(obj({ folders: Folders, question: str(), other: opt(str()) }), Looked),
		/** What a message would get (`Vault.would`). */
		would: method(obj({ text: str(), title: str() }), obj({ lines: arr(str()), why: str() })),
		/** Which lines a new one touches (`Vault.touching`); `null`: nobody can say. */
		touching: method(obj({ text: str(), lines: arr(str()) }), union([arr(num()), nul()])),
		/** The name of the note of a chat that works in `folders`; `""`: none. */
		project: method(obj({ folders: Folders }), obj({ title: str() })),
	},
});

/** Serves the memory on `host`. */
export function serveVault(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VaultHost, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const opened = self.open(
			async () => {
				const dir = join(runtime.value.dataDir, vaultPlugin.name);
				mkdirSync(dir, { recursive: true, mode: 0o700 });
				const indexer = new Indexer(pluginFile("indexer/main.mjs"), join(dir, "documents.db"));
				const vault = new Vault(indexer);
				await vault.begin();
				return { indexer, vault };
			},
			({ indexer }) => indexer.close(),
		);
		return {
			tell: (args, ctx) => opened.value.vault.tell(args, ctx.abortSignal),
			look: ({ folders, question, other }, ctx) =>
				opened.value.vault.look({ folders, question, other }, ctx.abortSignal),
			would: async (args, ctx) => {
				const { lines, why } = await opened.value.vault.would(args, ctx.abortSignal);
				return { lines: [...lines], why };
			},
			touching: async ({ text, lines }, ctx) =>
				(await opened.value.vault.touching(text, lines, ctx.abortSignal)) ?? null,
			project: async ({ folders }) => ({ title: await opened.value.vault.project(folders) }),
		};
	});
	/** Wishes to remember, of all chats: each sees what the one before it saved, or two that contradict would both go in. */
	let last: Promise<unknown> = Promise.resolve();
	const oneByOne = <T>(wish: () => Promise<T>): Promise<T> => {
		const run = last.then(wish, wish);
		last = run.catch(() => undefined);
		return run;
	};
	// Held from the start, so the documents are read before somebody asks.
	contribute(host, vaultPlugin.id("reading"), (part) => {
		part.get(VaultHost, {});
	});
	host.serve(
		VaultAgent,
		({ session }, _principal, _admitted, self) => {
			const vault = self.get(VaultHost, {});
			const desk = self.get(DeskHost, {});
			const runtime = self.registry(ServerRuntime);
			const given = givesTo(self, session, { kind: "agent", session });
			/** Whether switch `name` is on for the chat's agents now: none is while they hold no switches thing. */
			const on = async (name: VaultSwitch, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> => {
				const [nearest] = Object.entries(given.value)
					.filter(([, { kind, ticks }]) => kind === VaultToolsKind.name && ticks.includes("use"))
					.sort(([, one], [, other]) => one.depth - other.depth);
				if (nearest === undefined) return false;
				const [id, answer] = nearest;
				const thing = idOf(VaultToolsKind, {
					thing: id as ThingId,
					kind: answer.kind,
					implements: answer.implements,
				});
				if (thing === undefined) return false;
				const held = await ctx.get(VaultToolsKind.contract, { workspace: session, thing });
				const off = withTicks(held, "read")?.disabled.value ?? VAULT_SWITCHES;
				return !(off as readonly string[]).includes(name);
			};
			const root = <T>(fn: (as: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Context) =>
				runtime.value.host.root(fn, ctx);
			const foldersOf = (folder: Folder | null, ctx: Context) => root((as) => foldersHere(session, folder, as), ctx);
			/** What saves in the notes, for a run that may: refused to any other. */
			const hands = async (askedBy: AskedBy, ctx: Ctx<PiRoamPrincipal>): Promise<Hands> => {
				if (!(await on("notes", ctx))) throw forbidden("vault-memory: the notes are switched off here");
				if (!(await root((as) => asksThemselves(askedBy, as), ctx)))
					throw forbidden(
						"vault-memory: only a message the Pi's owner typed in this chat can change their notes, and nobody else's; " +
							"nothing was saved",
					);
				return {
					notes: await desk.read({}, ctx),
					add: (line) => desk.add({ ...line, by: "chat" }, ctx),
					change: (line) => desk.change({ ...line, by: "chat" }, ctx),
					confirm: (line) => desk.confirm({ ...line, by: "chat" }, ctx),
					forget: (line) => desk.forget({ ...line, by: "chat" }, ctx),
					touching: async (text, lines) => (await vault.touching({ text, lines: [...lines] }, ctx)) ?? undefined,
				};
			};
			return {
				remember: ({ folder, askedBy, ...wish }, ctx) =>
					oneByOne(async () => {
						const own = await hands(askedBy, ctx);
						const { title } = await vault.project({ folders: await foldersOf(folder, ctx) }, ctx);
						return remember(wish, title, own);
					}),
				forget: ({ askedBy, line }, ctx) => oneByOne(async () => forget(line, await hands(askedBy, ctx))),
				tell: async ({ folder, askedBy, said, had }, ctx) => {
					if (!(await on("notes", ctx)) || !(await root((as) => answers(session, askedBy, as), ctx))) return null;
					return vault.tell({ folders: await foldersOf(folder, ctx), said, had }, ctx);
				},
				look: async ({ folder, askedBy, question, project }, ctx) => {
					if (!(await on("documents", ctx)))
						throw forbidden("vault-memory: looking up documents is switched off here");
					if (!(await root((as) => answers(session, askedBy, as), ctx)))
						throw forbidden(
							"vault-memory: the documents are the Pi's owner's and are only looked up in runs an owner asked for; " +
								"tell the person so",
						);
					return vault.look(
						{
							folders: await foldersOf(folder, ctx),
							question,
							...(project === undefined ? {} : { other: project }),
						},
						ctx,
					);
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("vault-memory: a chat's own agents only"),
				),
		},
	);
}

/** The folders that say which project a chat belongs to, on this laptop alone: its own, then the one its project has. */
async function foldersHere(session: SessionId, folder: Folder | null, root: Ctx<PiRoamPrincipal>): Promise<string[]> {
	const here: string = (await root.get(OneThing, { kind: ThisDevice.name })).thing.value;
	const folders = folder !== null && folder.machine === here ? [folder.path as string] : [];
	try {
		const { location } = await nearestDefaults(session, root);
		if (location?.kind === "folder" && location.location.machine === here) folders.push(location.location.folder);
	} catch (error) {
		reportError("vault-memory: reading a project's folder", error, root);
	}
	return folders;
}
