// Typefully: an approved idea becomes one draft in its side's set, with its picture. Nothing here can publish or set a
// time (`places/composio.ts` refuses it once more). A draft's title is its own, so after an answer that never came the
// draft is looked for before it is made again.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { callComposio } from "../places/composio.ts";
import { PlaceError } from "../places/types.ts";
import type { Side } from "../sides.ts";
import { accountOf, TYPEFULLY_ACCOUNT } from "./accounts.ts";
import type { Posts } from "./posts.ts";
import type { Post } from "./social.ts";

/** A draft as it is there. */
export type Draft = { readonly id: number; readonly link: string };

const UPLOAD_MS = 60_000;
/** How often and how long a picture's state is asked for: Typefully works on it for some seconds. */
const LOOKS = 20;
const LOOK_MS = 1_500;
/** The most pictures of one post on X. */
const IMAGES_MAX = 4;
/** How many of the newest drafts are looked through for one. */
const NEWEST = 50;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const changed = (): PlaceError => new PlaceError("failed", "Typefully answered in a form this plugin doesn't know");

const call = (
	action: Extract<Parameters<typeof callComposio>[0], `TYPEFULLY_${string}`>,
	side: Side,
	args: Readonly<Record<string, unknown>>,
	signal: AbortSignal,
) => callComposio(action, TYPEFULLY_ACCOUNT, { social_set_id: accountOf(side).set, ...args }, signal);

function draftOf(data: Record<string, unknown>): Draft {
	const id = Number(data.id ?? data.draft_id);
	const link = str(data.private_url);
	if (!Number.isSafeInteger(id) || id <= 0) throw changed();
	return { id, link: /^https:\/\/([a-z0-9-]+\.)*typefully\.com\//.test(link) ? link : "https://typefully.com" };
}

const newest = async (side: Side, signal: AbortSignal): Promise<Record<string, unknown>[]> => {
	const { results } = await call("TYPEFULLY_LIST_DRAFTS", side, { limit: NEWEST, order_by: "-created_at" }, signal);
	if (!Array.isArray(results)) throw changed();
	return results.filter(isRecord);
};

const PAGE = 50;
/** The most pages of one kind that are read: 200 drafts are more than anyone goes through. */
const PAGES = 4;

const timeOf = (value: unknown): EpochMs => {
	const time = Date.parse(str(value));
	return (Number.isNaN(time) ? 0 : time) as EpochMs;
};

async function ofStatus(side: Side, status: Post["status"], signal: AbortSignal): Promise<Post[]> {
	const found: Post[] = [];
	const order_by = status === "draft" ? "-updated_at" : "scheduled_date";
	for (let page = 0; page < PAGES; page++) {
		const args = { limit: PAGE, order_by, status, ...(page === 0 ? {} : { offset: page * PAGE }) };
		const { results } = await call("TYPEFULLY_LIST_DRAFTS", side, args, signal);
		if (!Array.isArray(results)) throw changed();
		for (const raw of results.filter(isRecord)) {
			const { id, link } = draftOf(raw);
			if (found.some((post) => post.id === id)) continue;
			found.push({
				id,
				title: (str(raw.draft_title) || str(raw.preview)).replace(/\s+/g, " ").trim().slice(0, 200),
				status,
				at: timeOf(raw.scheduled_date),
				edited: timeOf(raw.updated_at),
				link,
				x: raw.x_post_enabled === true,
				linkedin: raw.linkedin_post_enabled === true,
			});
		}
		if (results.length < PAGE) break;
	}
	return found;
}

/** The drafts of `side`, what is planned there, and what Typefully could not post. Nothing is changed by looking. */
export async function postsOf(side: Side, signal: AbortSignal): Promise<Post[]> {
	const all: Post[] = [];
	// One after the other: each is a program of its own on his laptop.
	// One he plans meanwhile is in both answers.
	for (const status of ["scheduled", "error", "draft"] as const)
		for (const post of await ofStatus(side, status, signal))
			if (!all.some(({ id }) => id === post.id)) all.push(post);
	return all;
}

/** The words of a post as they are in Typefully now, and how many pictures it has there. */
export async function wordsOf(
	side: Side,
	id: number,
	signal: AbortSignal,
): Promise<Posts & { readonly pictures: number }> {
	const { platforms } = await call("TYPEFULLY_GET_DRAFT", side, { draft_id: id }, signal);
	if (!isRecord(platforms)) throw changed();
	const of = (name: string) => {
		const platform = platforms[name];
		if (!isRecord(platform) || platform.enabled !== true || !Array.isArray(platform.posts)) return [];
		return platform.posts.filter(isRecord);
	};
	const pictures = (posts: readonly Record<string, unknown>[]) =>
		posts.reduce((sum, { media_ids }) => sum + (Array.isArray(media_ids) ? media_ids.length : 0), 0);
	const x = of("x");
	const linkedin = of("linkedin");
	return {
		x: x.map(({ text }) => str(text)),
		linkedin: linkedin.map(({ text }) => str(text)).join("\n\n"),
		pictures: Math.max(pictures(x), pictures(linkedin)),
	};
}

/** The titles of the newest drafts, planned and published posts of `side`: what the ideas shouldn't repeat. */
export async function titlesOf(side: Side, signal: AbortSignal): Promise<string[]> {
	return (await newest(side, signal)).map(({ draft_title, preview }) =>
		(str(draft_title) || str(preview)).replace(/\s+/g, " ").slice(0, 160),
	);
}

const wait = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		const timer = setTimeout(resolve, ms);
		signal.addEventListener("abort", () => {
			clearTimeout(timer);
			reject(signal.reason);
		});
	});

/** Gives a picture to Typefully: its id there, once it can be used. */
export async function upload(side: Side, name: string, png: Uint8Array, signal: AbortSignal): Promise<string> {
	const made = await call("TYPEFULLY_INITIALIZE_MEDIA_UPLOAD", side, { file_name: `${name}.png` }, signal);
	const address = str(made.upload_url);
	const media = str(made.media_id);
	// The address it gives is the only one a picture goes to: https, or a test's own machine.
	if (media === "" || !/^(https:\/\/|http:\/\/127\.0\.0\.1:\d+\/)/.test(address)) throw changed();
	const answer = await fetch(address, {
		method: "PUT",
		body: Buffer.from(png),
		redirect: "error",
		signal: AbortSignal.any([signal, AbortSignal.timeout(UPLOAD_MS)]),
	}).catch((error: unknown) => {
		if (signal.aborted) throw error;
		throw new PlaceError("failed", "The picture could not be given to Typefully");
	});
	await answer.body?.cancel();
	if (!answer.ok) throw new PlaceError("failed", "Typefully didn't take the picture");
	for (let looked = 0; looked < LOOKS; looked++) {
		const { status } = await call("TYPEFULLY_GET_MEDIA_STATUS", side, { media_id: media }, signal);
		if (status === "ready") return media;
		if (status === "failed" || status === "error")
			throw new PlaceError("failed", "Typefully couldn't use the picture");
		await wait(LOOK_MS, signal);
	}
	throw new PlaceError("failed", "Typefully took too long over the picture");
}

const withMedia = (texts: readonly string[], media: string) =>
	texts.map((text, at) => ({ text, ...(at === 0 && media !== "" ? { media_ids: [media] } : {}) }));

const platforms = ({ x, linkedin }: Posts, media: string) => ({
	...(x.some((text) => text.trim() !== "") ? { x: { enabled: true, posts: withMedia(x, media) } } : {}),
	...(linkedin.trim() === "" ? {} : { linkedin: { enabled: true, posts: withMedia([linkedin], media) } }),
});

/** The draft with `title`, if there is one. */
async function find(side: Side, title: string, signal: AbortSignal): Promise<Draft | undefined> {
	const found = (await newest(side, signal)).find(({ draft_title }) => str(draft_title) === title);
	return found === undefined ? undefined : draftOf(found);
}

/** Makes the draft, or gives the one that is there already with this title. `again`: an earlier try got no answer. */
export async function saveDraft(
	side: Side,
	draft: { readonly title: string; readonly posts: Posts; readonly notes: string; readonly media: string },
	again: boolean,
	signal: AbortSignal,
): Promise<Draft> {
	if (again) {
		const there = await find(side, draft.title, signal);
		if (there !== undefined) return there;
	}
	const made = await call(
		"TYPEFULLY_CREATE_DRAFT",
		side,
		{ draft_title: draft.title, platforms: platforms(draft.posts, draft.media), scratchpad_text: draft.notes },
		signal,
	);
	const there = Number(made.id ?? made.draft_id) > 0 ? draftOf(made) : await find(side, draft.title, signal);
	if (there === undefined) throw changed();
	return there;
}

/** Why a draft's picture can't be changed. */
export type Kept = "scheduled" | "gone";

/**
 * Puts picture `to` into a draft in the place of `from`, with its texts and any other picture as they are there now: he
 * may have changed them. One that is scheduled or published is left alone.
 */
export async function changePicture(
	side: Side,
	id: number,
	{ from, to }: { readonly from: string; readonly to: string },
	signal: AbortSignal,
): Promise<"changed" | Kept> {
	const now = await call("TYPEFULLY_GET_DRAFT", side, { draft_id: id }, signal);
	if (now.status !== "draft" || (now.scheduled_date ?? null) !== null) return "scheduled";
	if (!isRecord(now.platforms)) throw changed();
	const next: Record<string, unknown> = {};
	for (const name of ["x", "linkedin"] as const) {
		const platform = now.platforms[name];
		if (!isRecord(platform) || platform.enabled !== true || !Array.isArray(platform.posts)) continue;
		const posts = platform.posts.filter(isRecord).map(({ text, media_ids }) => ({
			text: str(text),
			media: Array.isArray(media_ids) ? media_ids.map(str).filter((one) => one !== "") : [],
		}));
		const [first] = posts;
		if (first === undefined) continue;
		// Taken out there, or never in it: the new one goes where a new draft has it.
		if (!posts.some(({ media }) => media.includes(from))) first.media = [to, ...first.media].slice(0, IMAGES_MAX);
		next[name] = {
			enabled: true,
			posts: posts.map(({ text, media }) => ({
				text,
				...(media.length === 0 ? {} : { media_ids: media.map((one) => (one === from ? to : one)) }),
			})),
		};
	}
	if (Object.keys(next).length === 0) return "gone";
	await call("TYPEFULLY_UPDATE_DRAFT", side, { draft_id: id, platforms: next }, signal);
	return "changed";
}
