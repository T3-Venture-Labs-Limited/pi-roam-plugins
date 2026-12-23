// The posts themselves: how long a text is for X and LinkedIn, and what makes one unfit. Used by the page, the server
// and the agent's tool alike, so all three say the same.
//
// X counts by its published rules (twitter-text v3): most of the Latin, Greek, Cyrillic, Hebrew and Arabic letters count
// one, anything else two, an emoji two whatever it is made of, a link 23. Compared with X's own library on his Playbooks
// and logs (22 December 2026).

import { ENDINGS } from "./domains.ts";

/** The most a post on X may have, by X's own count. */
export const X_MAX = 280;
/** The most posts of a thread. */
export const THREAD_MAX = 7;
export const LINKEDIN_MAX = 3_000;
/** How much of a LinkedIn post shows before "see more", about. */
export const LINKEDIN_FOLD = 210;

const LINK_WEIGHT = 23;
/** An address with `https://`, or a name with dots that may be one. */
const LINK =
	/https?:\/\/[^\s<>"“”]+|(?<![\p{L}\p{N}_@./-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\p{L}\p{N}_@-])(?:\/[^\s<>"“”]*)?/giu;
/** What ends a sentence is not part of a link; a bracket is, when it was opened in it. */
function endOf(link: string): number {
	let end = link.length;
	for (;;) {
		const last = link[end - 1];
		if (last === undefined) return 0;
		const opened =
			last === ")" && link.slice(0, end - 1).split("(").length > link.slice(0, end - 1).split(")").length;
		if (opened || !/[.,;:!?'"…)\]}*]/.test(last)) return end;
		end--;
	}
}

/** Whether what looks like a link is one for X: its name ends as names on the web do. */
function isLink(link: string): boolean {
	const name = link.replace(/^https?:\/\//i, "").split(/[/?#:]/)[0]!;
	return ENDINGS.has(name.split(".").at(-1)!.toLowerCase());
}

const EMOJI = /\p{RGI_Emoji}/gv;

const light = (code: number): boolean =>
	code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247);

/** How long `text` is on X. */
export function lengthOnX(text: string): number {
	let length = 0;
	const rest = text
		.normalize("NFC")
		.replace(LINK, (found) => {
			const link = found.slice(0, endOf(found));
			if (!isLink(link)) return found;
			length += LINK_WEIGHT;
			// Something stays in its place, or what is around it would become a word.
			return found.slice(link.length);
		})
		.replace(EMOJI, () => {
			length += 2;
			return "";
		});
	for (const letter of rest) length += light(letter.codePointAt(0)!) ? 1 : 2;
	return length;
}

/** How long `text` is on LinkedIn. */
export const lengthOnLinkedIn = (text: string): number => [...text].length;

/** An idea's posts; an empty side: it isn't for that platform. */
export type Posts = { readonly x: readonly string[]; readonly linkedin: string };

/** Why `posts` can't be a draft (`undefined`: they can); `at`: which post of the thread, from 1. */
export type Unfit =
	| { readonly kind: "nothing" | "long-thread" }
	| { readonly kind: "empty"; readonly at: number }
	| { readonly kind: "x-long"; readonly at: number; readonly by: number }
	| { readonly kind: "linkedin-long"; readonly by: number };

export function unfit({ x, linkedin }: Posts): Unfit | undefined {
	if (x.every((text) => text.trim() === "") && linkedin.trim() === "") return { kind: "nothing" };
	if (x.length > THREAD_MAX) return { kind: "long-thread" };
	for (const [index, text] of x.entries()) {
		if (text.trim() === "" && x.length > 1) return { kind: "empty", at: index + 1 };
		const by = lengthOnX(text) - X_MAX;
		if (by > 0) return { kind: "x-long", at: index + 1, by };
	}
	const by = lengthOnLinkedIn(linkedin) - LINKEDIN_MAX;
	return by > 0 ? { kind: "linkedin-long", by } : undefined;
}
