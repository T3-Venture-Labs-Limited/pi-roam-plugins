// What the chat of the day may look at: the web, one page, posts on X, and the content radar in Slack. Each is one fixed
// program that gets the words as data. A page is read by Parallel's machines, never from this laptop, so an address can't
// reach his own network. What comes back is strangers' text: cut to size, and given to the agent as material.

import { parallelPath, tregPath } from "../env.ts";
import { callComposio } from "../places/composio.ts";
import { type Ran, RunError, run } from "../places/run.ts";
import { PlaceError } from "../places/types.ts";
import { OWNER } from "../profile.ts";
import { RADAR } from "./accounts.ts";
import type { Where } from "./forms.ts";

const TIME_MS = 60_000;
/** The most text of one look. */
const TEXT_MAX = 14_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** Runs `program` and reads its answer as JSON. No error carries what it wrote. */
async function asked(program: string, args: readonly string[], signal: AbortSignal, input = ""): Promise<unknown> {
	let ran: Ran;
	try {
		ran = await run(program, args, { signal, timeoutMs: TIME_MS, input });
	} catch (error) {
		if (error instanceof RunError) throw new PlaceError("failed", error.message);
		throw error;
	}
	try {
		if (ran.code === 0) return JSON.parse(ran.stdout) as unknown;
	} catch {
		// Said below.
	}
	throw new PlaceError("failed", "It gave no answer that can be read");
}

/** Refuses what isn't the address of a page on the open web. */
function pageOf(address: string): string {
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		throw new PlaceError("failed", "That isn't an address");
	}
	if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "")
		throw new PlaceError("failed", "Only a page on the web can be read");
	return url.href;
}

async function web(query: string, days: number, now: number, signal: AbortSignal): Promise<string> {
	const since = new Date(now - days * DAY_MS).toISOString().slice(0, 10);
	const options = ["--json", "--max-results", "8", "--excerpt-max-chars-total", String(TEXT_MAX - 2_000)];
	const answer = await asked(
		parallelPath(),
		["search", ...options, ...(days > 0 ? ["--after-date", since] : []), "--", query],
		signal,
	);
	return list(isRecord(answer) ? answer.results : undefined)
		.map(({ url, title, publish_date, excerpts }) =>
			[
				`## ${str(title)}`,
				`${str(url)}${str(publish_date) === "" ? "" : ` (${str(publish_date)})`}`,
				...(Array.isArray(excerpts) ? excerpts.map(str) : []),
			].join("\n"),
		)
		.join("\n\n");
}

async function page(address: string, signal: AbortSignal): Promise<string> {
	const options = ["--json", "--full-content", "--full-content-max-chars", String(TEXT_MAX - 1_000)];
	const answer = await asked(parallelPath(), ["extract", ...options, "--", pageOf(address)], signal);
	const [found] = list(isRecord(answer) ? answer.results : undefined);
	if (found === undefined) throw new PlaceError("failed", "That page can't be read");
	const whole = str(found.full_content) || (Array.isArray(found.excerpts) ? found.excerpts.map(str).join("\n") : "");
	return `# ${str(found.title)}\n${str(found.publish_date)}\n\n${whole}`;
}

async function x(query: string, days: number, now: number, signal: AbortSignal): Promise<string> {
	const since = new Date(now - (days || 7) * DAY_MS).toISOString().slice(0, 10);
	const words = /\bsince:/i.test(query) ? query : `${query} since:${since}`;
	const call = (tool: string) =>
		asked(tregPath(), ["--json", "call", tool, "--data", "@-"], signal, JSON.stringify({ q: words }));
	// 200 calls a day are free; after that one costs a tenth of a cent.
	const answer = await call("treg.x.search.posts:free").catch((error: unknown) => {
		if (signal.aborted) throw error;
		return call("treg.x.search.posts");
	});
	const inner = isRecord(answer) && isRecord(answer.result) ? answer.result : answer;
	const output = isRecord(inner) && isRecord(inner.output) ? inner.output : {};
	const count = (value: unknown): string => String(Number(value) || 0);
	return list(output.posts)
		.map((post) => {
			// treg asks one of four services, and each names things its own way.
			const author = isRecord(post.author) ? post.author : isRecord(post.user_info) ? post.user_info : {};
			const who = str(post.screen_name) || str(post.author) || str(author.screen_name) || str(author.userName);
			const id = str(post.tweet_id) || str(post.id);
			const when = str(post.created_at) || str(post.created) || str(post.createdAt);
			const link = str(post.url) || `https://x.com/${who || "i"}/status/${id}`;
			const numbers = [
				[post.views ?? post.viewCount, "views"],
				[post.favorites ?? post.likes ?? post.likeCount, "likes"],
				[post.replies ?? post.replyCount, "replies"],
				[post.bookmarks ?? post.bookmarkCount, "bookmarks"],
			].flatMap(([value, name]) => (value === undefined || value === null ? [] : [`${count(value)} ${name}`]));
			return `@${who}, ${when}: ${numbers.join(", ")}\n${link}\n${cut(str(post.text), 1_200)}`;
		})
		.join("\n\n");
}

/** Slack's marks for a link and a person, as plain words. */
const plain = (text: string): string =>
	text
		.replace(/<(https?:[^|>]+)\|([^>]*)>/g, "$2 ($1)")
		.replace(/<(https?:[^>]+)>/g, "$1")
		.replace(/<[@#!][^>]*>/g, "");

async function radar(days: number, now: number, signal: AbortSignal): Promise<string> {
	const oldest = String(Math.floor((now - (days || 3) * DAY_MS) / 1_000));
	const data = await callComposio(
		"SLACK_FETCH_CONVERSATION_HISTORY",
		RADAR.account,
		{ channel: RADAR.channel, limit: 40, oldest },
		signal,
	);
	return list(data.messages)
		.map((message) => {
			const picked = list(message.reactions).some(({ name }) => str(name).startsWith("writing_hand"));
			return `${picked ? `[${OWNER} marked this one] ` : ""}${cut(plain(str(message.text)), 1_500)}`;
		})
		.filter((text) => text.trim() !== "")
		.join("\n\n");
}

/** Looks for `query` at `where`: what is there, as text; `""`: nothing. `days`: how far back (0: any time). */
export async function look(
	{
		where,
		query,
		days,
		now,
	}: { readonly where: Where; readonly query: string; readonly days: number; readonly now: number },
	signal: AbortSignal,
): Promise<string> {
	const found = await (where === "web"
		? web(query, days, now, signal)
		: where === "page"
			? page(query, signal)
			: where === "x"
				? x(query, days, now, signal)
				: radar(days, now, signal));
	return cut(found.trim(), TEXT_MAX);
}
