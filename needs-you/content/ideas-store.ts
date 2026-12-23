// The ideas on the server: what an agent wrote, what he decided, and what became of it. It checks no caller:
// `content/own.ts`'s objects admit them.
//
// An idea is taken for work in one commit, so nothing is drawn or saved twice; what a stop left half done is found by its
// columns: `asking` (with an agent) and `trying` (being saved in Typefully, whose answer may have been lost).

import { randomUUID } from "node:crypto";
import {
	and,
	arr,
	bool,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	eq,
	type FacetHost,
	gt,
	int,
	json,
	lte,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type RowOf,
	type SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { needsPlugin } from "../plugin.ts";
import { SIDES, type Side } from "../sides.ts";
import { IDEAS_MAX } from "./forms.ts";
import { ContentSettings, Idea, NewIdea, Source } from "./own.ts";

const Time = int<EpochMs>({ min: 0 });
const NEVER = 0 as EpochMs;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** How long an idea waits for him. */
const WAITS_MS = 3 * DAY_MS;
/** How long an idea is on the page. */
const SHOWN_MS = 30 * DAY_MS;
/** How long decisions are gathered before the work on them begins. */
export const GATHER_MS = 2 * 60_000;
/** How often a picture is drawn in one go: a design is put right a few times, not for ever. */
const DRAWN_MAX = 6;
const LISTED_MAX = 500;

/** What he starts with. */
export const FIRST: Readonly<Record<Side, ContentSettings>> = {
	personal: { on: true, time: "09:00", weekdays: false, model: null },
	company: { on: true, time: "09:00", weekdays: true, model: null },
};

const SideOf = oneOf(...SIDES);

/** A picture: its name, where it is, what it shows, and its id in Typefully once it is there. */
const Picture = obj({ picture: str(), path: str(), alt: str(), media: str() });

const Ideas = needsPlugin.table("ideas", {
	version: 1,
	columns: {
		id: str(),
		side: str<Side>(),
		day: str(),
		/** Its place in the day, from 1. */
		number: int(),
		at: int<EpochMs>(),
		topic: str(),
		pillar: str(),
		why: str(),
		sources: json(arr(Source), { version: 1 }),
		visual: str(),
		check: str(),
		x: json(arr(str()), { version: 1 }),
		linkedin: str(),
		comment: str(),
		/** The posts as the agent wrote them, once he changed them. */
		before: json(union([obj({ x: arr(str()), linkedin: str() }), nul()]), { version: 1 }),
		state: str<Idea["state"]>(),
		reason: str(),
		decidedAt: int<EpochMs>(),
		/** What his logs still have to say of it. */
		log: str<"" | "decision" | "picture">(),
		/** An agent still has to work on it: to draw, or to learn from his words. */
		todo: bool(),
		asking: bool(),
		drawn: int(),
		/** The picture's name, where it is, and what it shows. */
		picture: str(),
		path: str(),
		alt: str(),
		/** The picture's id in Typefully, once it is there. */
		media: str(),
		/** The picture in the draft that is there, while another one is tried for it. */
		old: json(union([Picture, nul()]), { version: 1 }),
		/** It is ready to become a draft, or to get its new picture. */
		ready: bool(),
		/** A draft was asked for, and no answer came yet. */
		trying: bool(),
		draft: int(),
		link: str(),
		problem: str(),
	},
	key: ["id"],
	indexes: { side: ["side", "at"], state: ["state", "at"] },
});

const Sides = needsPlugin.table("sides", {
	version: 1,
	columns: {
		side: str<Side>(),
		settings: json(ContentSettings, { version: 1 }),
		last: int<EpochMs>(),
		problem: str(),
		model: str(),
		session: str<SessionId>(),
		work: str<"" | "ideas" | "pictures">(),
		workingAt: int<EpochMs>(),
		/** The day the ideas under way are for. */
		day: str(),
		/** He said to begin now. */
		hurry: bool(),
		/** The rules the last work wrote. */
		learned: json(arr(str()), { version: 1 }),
	},
	key: ["side"],
});

const Chats = needsPlugin.table("content-chats", {
	version: 1,
	columns: { session: str<SessionId>(), at: int<EpochMs>(), archived: bool() },
	key: ["session"],
	indexes: { at: ["at"] },
});

type Row = RowOf<ColumnsOf<typeof Ideas>>;

/** An idea as an agent gets it to work on, or as it goes to Typefully. */
export const Job = obj({
	id: str(),
	side: SideOf,
	day: str(),
	number: int(),
	topic: str(),
	pillar: str(),
	why: str(),
	sources: arr(Source),
	visual: str(),
	check: str(),
	x: arr(str()),
	linkedin: str(),
	comment: str(),
	before: union([obj({ x: arr(str()), linkedin: str() }), nul()]),
	state: oneOf("proposed", "approved", "rejected", "expired"),
	reason: str(),
	picture: str(),
	path: str(),
	alt: str(),
	media: str(),
	old: union([Picture, nul()]),
	trying: bool(),
	draft: int(),
	link: str(),
	log: oneOf("", "decision", "picture"),
});
export type Job = Static<typeof Job>;

/** How a side stands, as the store has it. */
const SideState = obj({
	side: SideOf,
	settings: ContentSettings,
	last: Time,
	problem: str(),
	model: str(),
	session: str<SessionId>(),
	work: oneOf("", "ideas", "pictures"),
	workingAt: Time,
	day: str(),
	hurry: bool(),
	learned: arr(str()),
});
export type SideState = Static<typeof SideState>;

const Done = oneOf("done", "changed");

/** The ideas (see the file's head). */
export const IdeasStore = needsPlugin.local("content", {
	version: 1,
	params: {},
	members: {
		/** Every idea of the last 30 days, the newest first. */
		ideas: arr(obj({ side: SideOf, idea: Idea, at: Time, decidedAt: Time, todo: bool(), draft: int() })),
		sides: arr(SideState),
		choose: method(obj({ side: SideOf, settings: ContentSettings })),
		/** An agent begins on a side; `false`: one is at it already. */
		began: method(
			obj({
				side: SideOf,
				work: oneOf("ideas", "pictures"),
				session: str<SessionId>(),
				day: str(),
				model: str(),
				now: Time,
			}),
			bool(),
		),
		/** The ideas were asked for, whatever comes of it: the next time is another day's. */
		asked: method(obj({ side: SideOf, now: Time })),
		/** The agent's work ended; `problem`: why it went wrong (`""`: it didn't). */
		ended: method(obj({ side: SideOf, work: oneOf("ideas", "pictures"), problem: str(), model: str() })),
		/** A new idea of the day under way; its number, or 0: the day has all it can have, or has this topic. */
		add: method(obj({ side: SideOf, idea: NewIdea, now: Time }), obj({ number: int(), day: str() })),
		decide: method(
			obj({
				id: str(),
				verdict: oneOf("approved", "rejected"),
				x: arr(str()),
				linkedin: str(),
				reason: str(),
				now: Time,
			}),
			Done,
		),
		undo: method(obj({ id: str() }), Done),
		hurry: method(obj({ side: SideOf })),
		redraw: method(obj({ id: str(), wish: str(), now: Time }), Done),
		goOn: method(obj({ id: str(), picture: bool(), now: Time }), Done),
		/** Whether his decisions wait for an agent, long enough or because he said so. */
		waits: method(obj({ side: SideOf, now: Time }), bool()),
		/** Takes what waits as one batch for an agent. */
		take: method(obj({ side: SideOf }), arr(Job)),
		/** Counts a drawing for an idea with the agent now; `false`: it isn't one, or it was drawn too often. */
		drawing: method(obj({ side: SideOf, id: str() }), bool()),
		drawn: method(obj({ id: str(), path: str(), alt: str() })),
		job: method(obj({ id: str() }), union([Job, nul()])),
		/** Where picture `picture` of an idea is; `""`: it isn't that one any more. */
		pathOf: method(obj({ id: str(), picture: str() }), str()),
		/** What is ready to become a draft. */
		ready: method(obj({ side: SideOf }), arr(Job)),
		trying: method(obj({ id: str(), media: str() })),
		saved: method(obj({ id: str(), draft: int(), link: str() })),
		failed: method(obj({ id: str(), problem: str() })),
		/** What was taken for an agent that never began, as a stop came in between, waits again. Between two steps only. */
		comeBack: method(obj({ side: SideOf })),
		/** Decisions whose work began and that his logs don't have yet. */
		toLog: method(obj({ side: SideOf }), arr(Job)),
		logged: method(obj({ id: str() })),
		/** Whether an idea with the agent now has words or changes of his: only from those a rule can come. */
		mayLearn: method(obj({ side: SideOf }), bool()),
		/** The rules an agent wrote in the Playbook since its work began. */
		learned: method(obj({ side: SideOf, rules: arr(str()) })),
		/** Ideas he never answered leave: those that left. */
		tick: method(obj({ now: Time }), arr(Job)),
		chats: method(obj({}), arr(obj({ session: str<SessionId>(), at: Time, archived: bool() }))),
		chatMade: method(obj({ session: str<SessionId>(), now: Time })),
		chatGone: method(obj({ session: str<SessionId>(), archived: bool() })),
	},
});

function stepOf(row: Row): Idea["step"] {
	if (row.state !== "approved") return "none";
	if (row.problem !== "") return "stuck";
	if (row.asking) return "drawing";
	if (row.todo) return "waits";
	if (row.ready) return "saving";
	return row.link === "" ? "stuck" : "saved";
}

const ideaOf = (row: Row): Idea => ({
	id: row.id,
	day: row.day,
	topic: row.topic,
	pillar: row.pillar,
	why: row.why,
	sources: row.sources,
	visual: row.visual,
	check: row.check,
	x: row.x,
	linkedin: row.linkedin,
	comment: row.comment,
	state: row.state,
	step: stepOf(row),
	reason: row.reason,
	edited: row.before !== null,
	picture: row.picture,
	alt: row.alt,
	link: row.link,
	problem: row.problem,
	undo:
		(row.state === "approved" || row.state === "rejected") &&
		row.todo &&
		!row.asking &&
		row.picture === "" &&
		// From here on a draft may be there.
		!row.trying &&
		row.draft === 0,
});

const jobOf = (row: Row): Job => ({
	id: row.id,
	side: row.side,
	day: row.day,
	number: row.number,
	topic: row.topic,
	pillar: row.pillar,
	why: row.why,
	sources: row.sources,
	visual: row.visual,
	check: row.check,
	x: row.x,
	linkedin: row.linkedin,
	comment: row.comment,
	before: row.before,
	state: row.state,
	reason: row.reason,
	picture: row.picture,
	path: row.path,
	alt: row.alt,
	media: row.media,
	old: row.old,
	trying: row.trying,
	draft: row.draft,
	link: row.link,
	log: row.log,
});

const same = (row: Row, x: readonly string[], linkedin: string): boolean =>
	row.linkedin === linkedin && row.x.length === x.length && row.x.every((text, at) => text === x[at]);

const plain = (topic: string): string =>
	topic
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

/** Serves `IdeasStore` on `host`. */
export function serveIdeasStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(IdeasStore, (_params, self) => {
		const ideas = self.table(Ideas);
		const sides = self.table(Sides);
		const chats = self.table(Chats);
		const rows = self.query(
			ideas,
			query(Ideas).orderBy((r) => r.at, "desc"),
			LISTED_MAX,
		);
		const sideRows = self.query(sides, query(Sides), SIDES.length);
		const first = (side: Side): SideState => ({
			side,
			settings: FIRST[side],
			last: NEVER,
			problem: "",
			model: "",
			session: "" as SessionId,
			work: "",
			workingAt: NEVER,
			day: "",
			hurry: false,
			learned: [],
		});
		const sideNow = async (tx: Tx, side: Side): Promise<SideState> => (await tx.get(sides, { side })) ?? first(side);
		const onSide = (side: Side, change: Partial<SideState>, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => {
				tx.put(sides, { ...(await sideNow(tx, side)), ...change });
				return null;
			}, ctx);
		/** Changes idea `id` when `write` takes it. */
		const change = (id: string, ctx: Ctx<PiRoamPrincipal>, write: (row: Row) => Partial<Row> | undefined) =>
			self.tx(async (tx) => {
				const row = await tx.get(ideas, { id });
				const next = row === undefined ? undefined : write(row);
				if (next === undefined) return "changed" as const;
				tx.update(ideas, { id }, next);
				return "done" as const;
			}, ctx);
		/** The ideas of a side, the newest first (index `side`). */
		const ofSide = async (tx: Tx, side: Side) =>
			(
				await tx.page(
					ideas,
					query(Ideas)
						.where((r) => eq(r.side, side))
						.orderBy((r) => r.at, "desc"),
					LISTED_MAX,
				)
			).items;
		const waiting = (all: readonly Row[]) => all.filter(({ todo, asking }) => todo && !asking);
		return {
			ideas: self.derive([rows], ([all]) => {
				const newest = Math.max(0, ...all.map(({ at }) => at));
				return all
					.filter(({ at }) => at > newest - SHOWN_MS)
					.map((row) => ({
						side: row.side,
						idea: ideaOf(row),
						at: row.at,
						decidedAt: row.decidedAt,
						todo: row.todo && !row.asking,
						draft: row.draft,
					}));
			}),
			sides: self.derive([sideRows], ([all]) =>
				SIDES.map((side) => {
					const row = all.find((each) => each.side === side);
					return row === undefined ? first(side) : { ...row };
				}),
			),
			choose: ({ side, settings }, ctx) => onSide(side, { settings }, ctx),
			began: ({ side, work, session, day, model, now }, ctx) =>
				self.tx(async (tx) => {
					const at = await sideNow(tx, side);
					if (at.workingAt !== NEVER) return false;
					tx.put(sides, {
						...at,
						work,
						session,
						day,
						model,
						workingAt: now,
						hurry: false,
						...(work === "ideas" ? { problem: "" } : { learned: [] }),
					});
					return true;
				}, ctx),
			asked: ({ side, now }, ctx) => onSide(side, { last: now }, ctx),
			ended: ({ side, work, problem, model }, ctx) =>
				self.tx(async (tx) => {
					const at = await sideNow(tx, side);
					tx.put(sides, {
						...at,
						work: "",
						workingAt: NEVER,
						...(work === "ideas" ? { problem, model: model || at.model } : {}),
					});
					for (const row of await ofSide(tx, side)) {
						if (!row.asking) continue;
						const drawn = row.picture !== "" && row.ready;
						// An approved one without a picture waits for his word; a rejected one has nothing left to do.
						const stuck = row.state === "approved" && !drawn ? problem || "No picture came." : "";
						tx.update(ideas, { id: row.id }, { asking: false, todo: false, problem: stuck });
					}
					return null;
				}, ctx),
			add: ({ side, idea, now }, ctx) =>
				self.tx(async (tx) => {
					const { day, work, workingAt } = await sideNow(tx, side);
					if (work !== "ideas" || workingAt === NEVER) return { number: 0, day };
					const all = await ofSide(tx, side);
					const today = all.filter((row) => row.day === day);
					// Those of this turn: he may ask for more on a day.
					const now_ = today.filter(({ at }) => at >= workingAt);
					if (now_.length >= IDEAS_MAX || all.some(({ topic }) => plain(topic) === plain(idea.topic)))
						return { number: 0, day };
					const number = Math.max(0, ...today.map((row) => row.number)) + 1;
					tx.put(ideas, {
						...idea,
						sources: idea.sources.map((source) => ({ ...source })),
						x: [...idea.x],
						id: randomUUID(),
						side,
						day,
						number,
						// Two in one moment keep their order.
						at: (now + now_.length) as EpochMs,
						before: null,
						state: "proposed",
						reason: "",
						decidedAt: NEVER,
						log: "",
						todo: false,
						asking: false,
						drawn: 0,
						picture: "",
						path: "",
						alt: "",
						media: "",
						old: null,
						ready: false,
						trying: false,
						draft: 0,
						link: "",
						problem: "",
					});
					return { number, day };
				}, ctx),
			decide: ({ id, verdict, x, linkedin, reason, now }, ctx) =>
				change(id, ctx, (row) => {
					// One he didn't answer in time he may still want.
					if (row.state !== "proposed" && row.state !== "expired") return undefined;
					const decided = { state: verdict, reason, decidedAt: now, todo: true, log: "decision" } as const;
					if (verdict === "rejected" || same(row, x, linkedin)) return decided;
					return { ...decided, x: [...x], linkedin, before: { x: row.x, linkedin: row.linkedin } };
				}),
			undo: ({ id }, ctx) =>
				change(id, ctx, (row) =>
					ideaOf(row).undo
						? {
								state: "proposed",
								reason: "",
								decidedAt: NEVER,
								todo: false,
								ready: false,
								problem: "",
								log: "",
								...(row.before === null ? {} : { ...row.before, before: null }),
							}
						: undefined,
				),
			hurry: ({ side }, ctx) => onSide(side, { hurry: true }, ctx),
			redraw: ({ id, wish, now }, ctx) =>
				change(id, ctx, (row) =>
					row.state === "approved" && !row.asking && !row.trying && !row.ready
						? { todo: true, reason: wish, decidedAt: now, log: "picture", drawn: 0, problem: "" }
						: undefined,
				),
			goOn: ({ id, picture, now }, ctx) =>
				change(id, ctx, (row) => {
					if (stepOf(row) !== "stuck") return undefined;
					const go = { ready: true, todo: false, problem: "" } as const;
					// The draft that is there keeps its picture, and the page shows that one.
					if (!picture && row.draft > 0)
						return { ready: false, todo: false, trying: false, problem: "", ...(row.old ?? {}), old: null };
					if (!picture) return { ...go, picture: "", path: "", alt: "", media: "" };
					// The answer of an earlier try got lost: a draft may be there, with the picture there was then.
					if (row.trying) return go;
					// With a picture only the draft is left to do.
					if (row.picture !== "" && row.ready) return go;
					return { todo: true, decidedAt: now, drawn: 0, problem: "" };
				}),
			waits: ({ side, now }, ctx) =>
				self.tx(async (tx) => {
					const all = waiting(await ofSide(tx, side));
					if (all.length === 0) return false;
					const { hurry } = await sideNow(tx, side);
					return hurry || Math.max(...all.map(({ decidedAt }) => decidedAt)) <= now - GATHER_MS;
				}, ctx),
			take: ({ side }, ctx) =>
				self.tx(async (tx) => {
					const all = waiting(await ofSide(tx, side));
					for (const { id } of all) tx.update(ideas, { id }, { asking: true });
					tx.put(sides, { ...(await sideNow(tx, side)), hurry: false });
					return all.map(jobOf);
				}, ctx),
			drawing: ({ side, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(ideas, { id });
					if (row === undefined || row.side !== side || !row.asking || row.state !== "approved") return false;
					if (row.drawn >= DRAWN_MAX) return false;
					tx.update(ideas, { id }, { drawn: row.drawn + 1 });
					return true;
				}, ctx),
			drawn: ({ id, path, alt }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(ideas, { id });
					// It is one draft's picture from here on, whatever the agent does after: the newest one counts.
					if (!row?.asking) return null;
					const { picture, path: at, alt: shows, media, draft } = row;
					// The one in the draft, till another one took its place.
					const old = row.old ?? (draft > 0 ? { picture, path: at, alt: shows, media } : null);
					tx.update(ideas, { id }, { path, alt, picture: randomUUID(), media: "", ready: true, problem: "", old });
					return null;
				}, ctx),
			job: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(ideas, { id });
					return row === undefined ? null : jobOf(row);
				}, ctx),
			pathOf: ({ id, picture }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(ideas, { id });
					return row !== undefined && row.picture === picture ? row.path : "";
				}, ctx),
			ready: ({ side }, ctx) =>
				self.tx(
					async (tx) =>
						(await ofSide(tx, side))
							.filter(
								(row) =>
									row.state === "approved" && row.ready && !row.asking && !row.todo && row.problem === "",
							)
							.map(jobOf),
					ctx,
				),
			trying: async ({ id, media }, ctx) => {
				await change(id, ctx, () => ({ trying: true, media }));
				return null;
			},
			saved: async ({ id, draft, link }, ctx) => {
				await change(id, ctx, () => ({ ready: false, trying: false, old: null, draft, link, problem: "" }));
				return null;
			},
			failed: async ({ id, problem }, ctx) => {
				await change(id, ctx, () => ({ problem }));
				return null;
			},
			comeBack: ({ side }, ctx) =>
				self.tx(async (tx) => {
					if ((await sideNow(tx, side)).workingAt !== NEVER) return null;
					for (const { id, asking } of await ofSide(tx, side))
						if (asking) tx.update(ideas, { id }, { asking: false });
					return null;
				}, ctx),
			toLog: ({ side }, ctx) =>
				self.tx(
					async (tx) =>
						(await ofSide(tx, side)).filter((row) => row.log !== "" && (row.asking || !row.todo)).map(jobOf),
					ctx,
				),
			logged: async ({ id }, ctx) => {
				await change(id, ctx, () => ({ log: "" }));
				return null;
			},
			mayLearn: ({ side }, ctx) =>
				self.tx(
					async (tx) =>
						(await ofSide(tx, side)).some((row) => row.asking && (row.reason !== "" || row.before !== null)),
					ctx,
				),
			learned: ({ side, rules }, ctx) => onSide(side, { learned: rules }, ctx),
			tick: ({ now }, ctx) =>
				self.tx(async (tx) => {
					// Index `state`.
					const old = await tx.page(
						ideas,
						query(Ideas).where((r) => and(eq(r.state, "proposed"), lte(r.at, (now - WAITS_MS) as EpochMs))),
						LISTED_MAX,
					);
					for (const { id } of old.items) tx.update(ideas, { id }, { state: "expired" });
					return old.items.map(jobOf);
				}, ctx),
			chats: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `at`: at most 14 days of them.
					const { items } = await tx.page(
						chats,
						query(Chats)
							.where((r) => gt(r.at, NEVER))
							.orderBy((r) => r.at, "asc"),
						1_000,
					);
					return items.map(({ session, at, archived }) => ({ session, at, archived }));
				}, ctx),
			chatMade: ({ session, now }, ctx) =>
				self.tx((tx) => {
					tx.put(chats, { session, at: now, archived: false });
					return null;
				}, ctx),
			chatGone: ({ session, archived }, ctx) =>
				self.tx((tx) => {
					if (archived) tx.update(chats, { session }, { archived });
					else tx.delete(chats, { session });
					return null;
				}, ctx),
		};
	});
}
