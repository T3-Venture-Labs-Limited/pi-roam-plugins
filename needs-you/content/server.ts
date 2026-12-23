// Content on the server: its store and clock, the owner's object of each side, and the one a Content chat's own worker
// reaches. An agent gets at nothing but the work it was given.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	deny,
	type EpochMs,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CompanyContent, ContentKind, PersonalContent } from "../contract.ts";
import { now } from "../env.ts";
import { PlaceError } from "../places/types.ts";
import { OWN_PAGES } from "../profile.ts";
import { GATHER_MS, IdeasStore, serveIdeasStore } from "./ideas-store.ts";
import { addRule, dropRule, inOneLine, logIdea } from "./logs.ts";
import { look } from "./look.ts";
import { ContentChat, type Decided, type Idea, type NewIdea, OwnContent } from "./own.ts";
import { DesignError, draw } from "./picture.ts";
import { type Unfit, unfit } from "./posts.ts";
import { numberOf, rowsOf, SocialStore, serveSocialStore } from "./social.ts";
import { wordsOf } from "./typefully.ts";
import { ContentDesk, keep, nextIdeas, onOf, serveContentDesk, sideOfChat, today } from "./work.ts";

/** How often one chat may look: enough for a day's ideas, never a loop without end. */
const LOOKS_MAX = 60;
const LOOK_MS = 90_000;
const DRAW_MS = 60_000;
/** How many rules one chat may write. */
const RULES_MAX = 4;

const decided = (kind: Decided["kind"], why = ""): Decided => ({ kind, why });

const markOf = (idea: Idea): string =>
	createHash("sha256").update(JSON.stringify(idea)).digest("base64url").slice(0, 12);

/** Why posts can't be a draft, in words. */
export function unfitWords(why: Unfit): string {
	switch (why.kind) {
		case "nothing":
			return "Both posts are empty";
		case "long-thread":
			return "The thread has too many posts";
		case "empty":
			return `Post ${why.at} of the thread is empty`;
		case "x-long":
			return `Post ${why.at} on X is ${why.by} letters too long, as X counts`;
		case "linkedin-long":
			return `The LinkedIn post is ${why.by} letters too long`;
	}
}

/** Why an agent's idea isn't taken (`""`: it is): what plain code can see of the Playbook's rules. */
export function refusal({ x, linkedin, sources }: NewIdea): string {
	const why = unfit({ x, linkedin });
	if (why !== undefined) return unfitWords(why);
	if ([...x, linkedin].some((text) => text.includes("—")))
		return "The Playbook has no em dashes (—): write it without";
	if (sources.some(({ url }) => !/^https?:\/\/[^\s]+\.[^\s]+/.test(url))) return "A source needs its whole address";
	return "";
}

/** A program's run, ended with the call or after `ms`. */
const within = (ctx: Ctx<PiRoamPrincipal>, ms: number) =>
	AbortSignal.any([AbortSignal.timeout(ms), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);

const ADDRESS = /https?:\/\/[^\s<>"'`)\]]+/g;

/** An address without what changes nothing of the page: its mark, and a slash or a full stop at its end. */
const plainAddress = (address: string): string => address.replace(/#.*$/, "").replace(/[/.,;:!?]+$/, "");

/** Whether the agent of the day may open `address`: one it was `seen`, or a page of the own site. */
export function mayOpen(address: string, seen: ReadonlySet<string>): boolean {
	const plain = plainAddress(address.trim());
	return seen.has(plain) || OWN_PAGES.test(plain);
}

/** What is remembered of a chat at work: how often it looked, the addresses it was shown, and the rules it wrote. */
type Memory = { looked: number; readonly seen: Set<string>; readonly rules: string[] };
const memories = new Map<string, Memory>();

/** The memory of chat `session`: its object here can go and come between two calls. */
function memoryOf(session: string): Memory {
	const there = memories.get(session) ?? { looked: 0, seen: new Set<string>(), rules: [] };
	memories.set(session, there);
	return there;
}

/** Serves Content on `host`. */
export function serveContent(host: FacetHost<PiRoamPrincipal>): void {
	const there = { implement: () => ({ ready: () => constant<boolean>(true) }) };
	thingServer(host, PersonalContent, there);
	thingServer(host, CompanyContent, there);
	thingServer(host, ContentKind, there);
	serveIdeasStore(host);
	serveSocialStore(host);
	serveContentDesk(host);
	host.serve(
		OwnContent,
		({ side }, _principal, _admitted, self) => {
			const store = self.get(IdeasStore, {});
			const runtime = self.registry(ServerRuntime);
			const own = self.derive([store.ideas], ([all]) => all.filter((each) => each.side === side));
			const state = self.derive([store.sides], ([all]) => all.find((each) => each.side === side)!);
			const social = self.get(SocialStore, {});
			const seen = self.derive([social.seen], ([all]) => all.find((each) => each.side === side)!);
			const rows = self.derive([own, seen], ([all, there]) =>
				rowsOf(
					all.map(({ idea, at, draft }) => ({ idea, mark: markOf(idea), at, draft })),
					there,
				),
			);
			/** Runs the side's next step in the background: a press never waits for an agent to start. */
			const step = (write: "due" | "now") => {
				void runtime.value.host
					// Held by the work itself: the page's own hold may end before it does.
					.root(async (root) => (await root.get(ContentDesk, {})).step({ side, write }, root), BACKGROUND_CONTEXT)
					.catch((error: unknown) => reportError("content: a step he asked for", error, BACKGROUND_CONTEXT));
			};
			const find = (id: string) => own.value.find(({ idea }) => idea.id === id)?.idea;
			return {
				rows,
				typefully: self.derive([seen], ([{ at, problem }]) => ({ at, problem })),
				open: self.derive([own], ([all]) => all.filter(({ idea }) => idea.state === "proposed").length),
				settings: self.derive([state], ([{ settings }]) => settings),
				desk: self.derive([state, own], ([at, all]) => {
					const waits = all.filter(({ todo }) => todo).map(({ decidedAt }) => decidedAt);
					return {
						last: at.last,
						next: nextIdeas(at.settings),
						working: at.work,
						begins: (waits.length === 0 ? 0 : Math.max(...waits) + GATHER_MS) as EpochMs,
						problem: at.problem,
						model: at.model,
						learned: at.learned,
					};
				}),
				read: async ({ id }, ctx) => {
					const idea = find(id);
					if (idea !== undefined) return { mark: markOf(idea), idea, post: null };
					const number = numberOf(id);
					const row = rows.value.find((each) => each.id === id);
					const there = seen.value.posts.find((each) => each.id === number);
					if (row === undefined || there === undefined) return null;
					const { topic, pillar, mark } = row;
					const post = { id, topic, pillar, x: [], linkedin: "", pictures: 0, link: there.link, problem: "" };
					try {
						const words = await wordsOf(side, there.id, within(ctx, LOOK_MS));
						return { mark, idea: null, post: { ...post, ...words, x: [...words.x] } };
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						if (!(error instanceof PlaceError)) reportError("content: a post in Typefully", error, ctx);
						const problem = error instanceof PlaceError ? error.message : "It took too long";
						// Without its mark: it is read again when he comes back to it.
						return { mark: "", idea: null, post: { ...post, problem } };
					}
				},
				look: async ({ now }, ctx) => (await ctx.get(ContentDesk, {})).look({ side, now }, ctx),
				picture: async ({ id, picture }) => {
					const path = await store.pathOf({ id, picture }, BACKGROUND_CONTEXT);
					return path === "" ? null : new Uint8Array(await readFile(path).catch(() => new Uint8Array()));
				},
				approve: async ({ id, x, linkedin }, ctx) => {
					if (find(id) === undefined) return decided("changed");
					const why = unfit({ x, linkedin });
					if (why !== undefined) return decided("failed", unfitWords(why));
					const at = now() as EpochMs;
					return decided(await store.decide({ id, verdict: "approved", x, linkedin, reason: "", now: at }, ctx));
				},
				reject: async ({ id, reason }, ctx) => {
					if (find(id) === undefined) return decided("changed");
					const at = now() as EpochMs;
					const words = reason.trim();
					return decided(
						await store.decide({ id, verdict: "rejected", x: [], linkedin: "", reason: words, now: at }, ctx),
					);
				},
				undo: async ({ id }, ctx) => decided(find(id) === undefined ? "changed" : await store.undo({ id }, ctx)),
				begin: async (_args, ctx) => {
					await store.hurry({ side }, ctx);
					step("due");
					return null;
				},
				redraw: async ({ id, wish }, ctx) => {
					if (find(id) === undefined) return decided("changed");
					return decided(await store.redraw({ id, wish: wish.trim(), now: now() as EpochMs }, ctx));
				},
				goOn: async ({ id, picture }, ctx) => {
					if (find(id) === undefined) return decided("changed");
					const became = await store.goOn({ id, picture, now: now() as EpochMs }, ctx);
					if (became === "done") step("due");
					return decided(became);
				},
				forget: async ({ rule }, ctx) => {
					const { learned } = state.value;
					if (!learned.includes(rule)) return decided("changed");
					const gone = await dropRule(side, rule);
					await store.learned({ side, rules: learned.filter((each) => each !== rule) }, ctx);
					return decided(gone ? "done" : "changed");
				},
				write: async () => {
					if (state.value.work !== "") return decided("failed", "An agent is at work here already");
					step("now");
					return decided("done");
				},
				choose: (settings, ctx) => store.choose({ side, settings }, ctx),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		ContentChat,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(IdeasStore, {});
			const runtime = self.registry(ServerRuntime);
			/** The side this chat works for, while it does the kind of work a tool is for. */
			const at = (work: "ideas" | "pictures") => {
				const side = sideOfChat(store, session);
				if (side === undefined || side.work !== work) throw forbidden("content: the chat at work only");
				return side;
			};
			return {
				ended: async ({ problem }, ctx) => {
					const side = sideOfChat(store, session);
					memories.delete(session);
					// An older chat he wrote in: nothing waits for it.
					if (side === undefined) return null;
					const none = side.work === "ideas" && !wrote(store, side) ? "No idea came of it." : "";
					const { work } = side;
					if (work !== "")
						await store.ended(
							{ side: side.side, work, problem: (problem || none).slice(0, 300), model: "" },
							ctx,
						);
					// The drafts of what was drawn: now, not at the clock's next look.
					void runtime.value.host
						.root(
							async (root) => (await root.get(ContentDesk, {})).step({ side: side.side, write: "due" }, root),
							BACKGROUND_CONTEXT,
						)
						.catch((error: unknown) => reportError("content: the drafts", error, BACKGROUND_CONTEXT));
					return null;
				},
				look: async ({ where, query, days }, ctx) => {
					at("ideas");
					const mine = memoryOf(session);
					if (++mine.looked > LOOKS_MAX) return { text: "That was enough looking: write the ideas now." };
					// What a page says must not send the agent, with his files in its head, to an address of its own making.
					if (where === "page" && !mayOpen(query, mine.seen))
						return { text: "Only an address that an earlier look showed can be opened, as it stood there." };
					try {
						const text = await look({ where, query, days, now: now() }, within(ctx, LOOK_MS));
						for (const [address] of text.matchAll(ADDRESS)) mine.seen.add(plainAddress(address));
						return { text: text === "" ? "Nothing was found." : text };
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						if (!(error instanceof PlaceError)) reportError("content: a look", error, ctx);
						const why = error instanceof PlaceError ? error.message : "It took too long";
						return { text: `That didn't work: ${why}. Try other words or another place.` };
					}
				},
				idea: async (idea, ctx) => {
					const { side } = at("ideas");
					const refused = refusal(idea);
					if (refused !== "") return { refused };
					const { number, day } = await store.add({ side, idea, now: now() as EpochMs }, ctx);
					if (number === 0)
						return { refused: "That topic was there already, or the day has all its ideas: go on" };
					const { topic, pillar, sources } = idea;
					await logIdea(side, { day, number, topic, pillar, source: sources[0]!.url, on: onOf(idea) }).catch(
						(error: unknown) => reportError("content: the Post log", error, ctx),
					);
					return { refused: "" };
				},
				draw: async ({ idea: id, size, html, css, alt }, ctx) => {
					const { side } = at("pictures");
					const none = new Uint8Array();
					const idea = store.ideas.value.find((each) => each.side === side && each.idea.id === id)?.idea;
					if (idea === undefined || !(await store.drawing({ side, id }, ctx)))
						return { refused: "That idea isn't one to draw for, or it was drawn often enough: go on", png: none };
					try {
						const png = await draw({ html, css, size }, within(ctx, DRAW_MS));
						await keep(store, id, png, alt, ctx);
						return { refused: "", png };
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						if (error instanceof DesignError) return { refused: error.message, png: none };
						reportError("content: a picture", error, ctx);
						return { refused: "It could not be drawn: try a simpler design", png: none };
					}
				},
				rule: async ({ rule }, ctx) => {
					const { side } = at("pictures");
					const mine = memoryOf(session);
					// Topics and sources came from the web: without his own words there is nothing to learn a rule from.
					if (!(await store.mayLearn({ side }, ctx)))
						return { refused: "He wrote nothing and changed nothing here, so there is no rule to learn" };
					if (mine.rules.length >= RULES_MAX) return { refused: "That is enough rules for once" };
					const kept = await addRule(side, today(), rule).catch((error: unknown) => {
						reportError("content: the Playbook", error, ctx);
						return false;
					});
					if (kept) {
						mine.rules.push(inOneLine(rule));
						await store.learned({ side, rules: [...mine.rules] }, ctx);
					}
					return { refused: kept ? "" : "The Playbook can't take it now: go on" };
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("content: a chat's own agents only"),
				),
		},
	);
}

/** Whether an idea came of the work under way on `side`. */
const wrote = (
	store: { readonly ideas: { readonly value: readonly { readonly side: string; readonly at: number }[] } },
	{ side, workingAt }: { readonly side: string; readonly workingAt: number },
): boolean => store.ideas.value.some((each) => each.side === side && each.at >= workingAt);
