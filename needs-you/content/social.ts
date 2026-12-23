// What is in Typefully beside the ideas (`SocialStore`): the drafts, what is planned and what failed there, of each side,
// as they were at the last look. And how both together are sorted on the page (`rowsOf`).

import {
	arr,
	bool,
	type EpochMs,
	type FacetHost,
	int,
	json,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { needsPlugin } from "../plugin.ts";
import { SIDES, type Side } from "../sides.ts";
import type { Idea, IdeaRow } from "./own.ts";

const Time = int<EpochMs>({ min: 0 });
const NEVER = 0 as EpochMs;

/** A post in Typefully. */
export const Post = obj({
	id: int(),
	title: str(),
	/** `error`: Typefully could not post it. */
	status: oneOf("draft", "scheduled", "error"),
	/** When it goes out (0: no time). */
	at: Time,
	edited: Time,
	link: str(),
	x: bool(),
	linkedin: bool(),
});

/** A post in Typefully (see `Post`). */
export type Post = Static<typeof Post>;

const Seen = obj({
	side: oneOf(...SIDES),
	/** When it was last looked at (0: never), and why the last look failed (`""`: it didn't). */
	at: Time,
	problem: str(),
	posts: arr(Post),
});

/** A side's posts in Typefully at the last look. */
export type Seen = Static<typeof Seen>;

/** The posts there (see the file's head). */
export const SocialStore = needsPlugin.local("social", {
	version: 1,
	params: {},
	members: {
		seen: arr(Seen),
		/** What a look found; `began`: when it began. */
		found: method(obj({ side: oneOf(...SIDES), posts: arr(Post), began: Time })),
		failed: method(obj({ side: oneOf(...SIDES), problem: str() })),
		/** A draft was just made: it is there from now on. */
		made: method(obj({ side: oneOf(...SIDES), post: Post })),
	},
});

const Social = needsPlugin.table("social", {
	version: 1,
	columns: {
		side: str<Side>(),
		at: int<EpochMs>(),
		problem: str(),
		posts: json(
			arr(
				obj({
					id: int(),
					title: str(),
					status: oneOf("draft", "scheduled", "error"),
					at: int<EpochMs>(),
					edited: int<EpochMs>(),
					link: str(),
					x: bool(),
					linkedin: bool(),
				}),
			),
			{ version: 1 },
		),
	},
	key: ["side"],
});

const first = (side: Side): Seen => ({ side, at: NEVER, problem: "", posts: [] });

/** Serves `SocialStore` on `host`. */
export function serveSocialStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SocialStore, (_params, self) => {
		const social = self.table(Social);
		const rows = self.query(social, query(Social), SIDES.length);
		return {
			seen: self.derive([rows], ([all]) =>
				SIDES.map((side) => {
					const row = all.find((each) => each.side === side);
					return row === undefined ? first(side) : { ...row };
				}),
			),
			found: ({ side, posts, began }, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(social, { side });
					// Made while it looked: the answer may not have it yet.
					const newer = (old?.posts ?? []).filter(
						({ id, edited }) => edited >= began && !posts.some((post) => post.id === id),
					);
					tx.put(social, { side, at: began, problem: "", posts: [...newer, ...posts] });
					return null;
				}, ctx),
			failed: ({ side, problem }, ctx) =>
				self.tx(async (tx) => {
					tx.put(social, { ...((await tx.get(social, { side })) ?? first(side)), problem });
					return null;
				}, ctx),
			made: ({ side, post }, ctx) =>
				self.tx(async (tx) => {
					const old = (await tx.get(social, { side })) ?? first(side);
					tx.put(social, { ...old, posts: [post, ...old.posts.filter(({ id }) => id !== post.id)] });
					return null;
				}, ctx),
		};
	});
}

/** An idea with its draft in Typefully (0: none). */
export type Placed = { readonly idea: Idea; readonly mark: string; readonly at: number; readonly draft: number };

/** The id of a post in Typefully that didn't come from an idea here. */
export const postId = (id: number): string => `t${id}`;

/** The number of a post's id; `undefined`: it is an idea's. */
export const numberOf = (id: string): number | undefined => (/^t\d{1,15}$/.test(id) ? Number(id.slice(1)) : undefined);

/** A draft's title without what the plugin puts before the topic: `DAILY 2026-12-22 · News · The topic`. */
export function titleOf(title: string): { readonly topic: string; readonly pillar: string } {
	const [, pillar, topic] = /^[A-Z ]{2,20} \d{4}-\d\d-\d\d · ([^·]+) · (.+)$/.exec(title) ?? [];
	return topic === undefined || pillar === undefined ? { topic: title, pillar: "" } : { topic, pillar: pillar.trim() };
}

/** Where an idea is on the page; `undefined`: its post is out, or its draft was thrown away in Typefully. */
function tabOf({ idea, draft }: Placed, post: Post | undefined, looked: boolean): IdeaRow["tab"] | undefined {
	if (idea.state === "proposed") return "review";
	if (idea.state !== "approved") return "rejected";
	// Something went wrong: he says what happens.
	if (idea.step === "stuck") return "review";
	if (post !== undefined) return post.status === "draft" ? "drafts" : "scheduled";
	return draft === 0 || !looked ? "drafts" : undefined;
}

/**
 * Every line of the page, sorted as its tabs show them. To review: what is stuck, then the newest day. Drafts: what is
 * still being made, then the last edited. Scheduled: what failed, then the next one to go out. Rejected: the newest day.
 */
export function rowsOf(ideas: readonly Placed[], { at: lookedAt, posts }: Seen): IdeaRow[] {
	const byDraft = new Map(ideas.filter(({ draft }) => draft > 0).map((each) => [each.draft, each]));
	const byPost = new Map(posts.map((post) => [post.id, post]));
	const lines: { readonly row: IdeaRow; readonly order: readonly number[] }[] = [];
	const add = (row: IdeaRow, ...order: number[]) => lines.push({ row, order });
	for (const placed of ideas) {
		const { idea, mark, at, draft } = placed;
		const post = byPost.get(draft);
		const tab = tabOf(placed, post, lookedAt !== 0);
		if (tab === undefined) continue;
		const row: IdeaRow = {
			id: idea.id,
			mark,
			tab,
			day: idea.day,
			topic: idea.topic,
			pillar: idea.pillar,
			state: idea.state,
			step: idea.step,
			problem: idea.problem !== "",
			planned: post?.at ?? NEVER,
			edited: NEVER,
			failed: post?.status === "error",
			x: idea.x.length > 0,
			linkedin: idea.linkedin !== "",
		};
		const day = -Date.parse(idea.day);
		if (tab === "scheduled") add(row, row.failed ? 0 : 1, row.planned);
		else if (tab === "drafts") add(row, idea.step === "saved" ? 1 : 0, -(post?.edited ?? at));
		else add(row, idea.step === "stuck" ? 0 : 1, day, at);
	}
	for (const post of posts) {
		if (byDraft.has(post.id)) continue;
		const failed = post.status === "error";
		const row: IdeaRow = {
			id: postId(post.id),
			mark: `${post.edited}.${post.status}.${post.at}`,
			tab: post.status === "draft" ? "drafts" : "scheduled",
			day: "",
			...titleOf(post.title),
			state: "approved",
			step: "saved",
			problem: false,
			planned: post.at,
			edited: post.edited,
			failed,
			x: post.x,
			linkedin: post.linkedin,
		};
		if (post.status === "draft") add(row, 1, -post.edited);
		else add(row, failed ? 0 : 1, post.at);
	}
	return lines
		.sort((a, b) => a.order.reduce((by, value, at) => by || value - (b.order[at] ?? 0), 0))
		.map(({ row }) => row);
}
