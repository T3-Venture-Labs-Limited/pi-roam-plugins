// One Gmail mailbox, read through composio: the unread conversations where someone waits for him, one read again, and a
// reply saved as a draft. Who a reply goes to is worked out here from the mail itself, never by the drafting agent.
// A draft is always read back, as Gmail changes its text and a wrong conversation id gives no error. Here are also the
// plain-text helpers that Beeper's side uses: HTML to text, quoted history off, and "are these the same words".

import { timeZone } from "../env.ts";
import { MAIL_ACCOUNTS, OTHER_ADDRESSES, SMALL_MAILBOXES } from "../profile.ts";
import { type ComposioAction, callComposio, NotThere } from "./composio.ts";
import { eachOf } from "./run.ts";
import {
	type Address,
	type Conversation,
	type Found,
	kept,
	MAILBOXES,
	type Mailbox,
	type Message,
	PlaceError,
	type Reading,
	type Saved,
} from "./types.ts";

/** His own addresses: never someone who waits, never a recipient. */
const OWN: ReadonlySet<string> = new Set([...MAILBOXES, ...OTHER_ADDRESSES].map((address) => address.toLowerCase()));

const QUERY = "in:inbox is:unread -category:promotions -category:social newer_than:21d";
const PAGE_SIZE = 25;
const MAX_PAGES = 8;
const MAX_THREAD_PAGES = 50;
/** How many conversations one check reads at most: each takes a few seconds. */
const MAX_READS = 40;
const AT_ONCE = 4;
const MAX_MESSAGES = 8;
const MAX_HTML = 1_000_000;

/** How many new conversations one check of a mailbox takes. */
const limitOf = (mailbox: Mailbox): number => (SMALL_MAILBOXES.includes(mailbox) ? 5 : 25);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const changed = (): PlaceError => new PlaceError("failed", "Gmail answered in a form this plugin doesn't know");

// Plain text

const ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
	euro: "€",
	copy: "©",
};

const decoded = (text: string): string =>
	text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
		if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
		const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

/** Tags that start a paragraph, and tags that start a line. */
const PARAGRAPH = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "table", "pre"]);
const LINE = new Set(["div", "li", "tr", "hr", "section", "article", "header", "footer"]);
/** Tags whose inside is no text of the message. */
const DROPPED = new Set(["script", "style", "title", "template", "noscript", "svg"]);

/** Whether a text is HTML rather than plain text that mentions a `<` somewhere. */
export const looksLikeHtml = (text: string): boolean =>
	/<\/?(?:html|body|div|p|br|table|span|a|ul|ol|li|strong|em|b|i|u|del|blockquote|pre|code|font|h[1-6])(?:\s[^<>]*)?\/?>/i.test(
		text,
	);

/**
 * HTML as plain text: scripts and styles dropped, line breaks and the words of links kept, everything else of a tag
 * gone. One pass over the input, so no mail can make it slow.
 */
export function htmlToText(html: string): string {
	const source = html.slice(0, MAX_HTML);
	// Where the HTML lays out its own lines, a newline in the source is only a space.
	const laidOut = /<(?:br|p|div|li|table)\b/i.test(source);
	// Pieces joined at the end, with what they end in kept by hand: looking back at a growing string would be slow.
	const pieces: string[] = [];
	let newlines = 0;
	let spaceLast = true;
	let started = false;
	let pre = 0;
	const push = (piece: string): void => {
		if (piece === "") return;
		pieces.push(piece);
		const tail = piece.slice(piece.trimEnd().length);
		const here = tail.split("\n").length - 1;
		if (tail.length === piece.length) newlines += here;
		else {
			newlines = here;
			started = true;
		}
		spaceLast = tail !== "";
	};
	const breaks = (count: number): void => {
		if (started && newlines < count) push("\n".repeat(count - newlines));
	};
	const text = (piece: string): void => {
		let words = decoded(piece);
		if (laidOut && pre === 0) {
			words = words.replace(/\s+/g, " ");
			if (words.startsWith(" ") && spaceLast) words = words.slice(1);
		}
		push(words);
	};
	const name = /<(\/?)([a-z][a-z0-9:-]*)/iy;
	let at = 0;
	while (at < source.length) {
		const open = source.indexOf("<", at);
		if (open < 0) {
			text(source.slice(at));
			break;
		}
		text(source.slice(at, open));
		if (source.startsWith("<!--", open)) {
			const end = source.indexOf("-->", open + 4);
			at = end < 0 ? source.length : end + 3;
			continue;
		}
		name.lastIndex = open;
		const tag = name.exec(source);
		if (tag === null) {
			if (source[open + 1] === "!" || source[open + 1] === "?") {
				const end = source.indexOf(">", open);
				at = end < 0 ? source.length : end + 1;
			} else {
				text("<");
				at = open + 1;
			}
			continue;
		}
		// The tag's end, past `>` inside quoted values.
		let end = name.lastIndex;
		let quote = "";
		for (; end < source.length; end++) {
			const char = source[end] as string;
			if (quote !== "") {
				if (char === quote) quote = "";
			} else if (char === '"' || char === "'") quote = char;
			else if (char === ">") break;
		}
		if (end >= source.length) {
			text(source.slice(open));
			break;
		}
		at = end + 1;
		const closing = tag[1] === "/";
		const element = (tag[2] as string).toLowerCase();
		if (DROPPED.has(element)) {
			if (closing || source[end - 1] === "/") continue;
			const close = new RegExp(`</${element}[\\s>]`, "ig");
			close.lastIndex = at;
			const found = close.exec(source);
			const after = found === null ? -1 : source.indexOf(">", found.index);
			at = after < 0 ? source.length : after + 1;
		} else if (element === "br") {
			push("\n");
		} else if (PARAGRAPH.has(element)) {
			if (element === "pre") pre = Math.max(0, pre + (closing ? -1 : 1));
			breaks(2);
		} else if (LINE.has(element)) {
			breaks(1);
			if (element === "li" && !closing) push("- ");
		} else if (element === "td" && closing) push(" ");
	}
	return pieces
		.join("")
		.split("\n")
		.map((line) => line.trimEnd())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

const QUOTE_HEADER = /^\s*(?:On\s.{0,300}\swrote|Op\s.{0,300}\sschreef\b.{0,200})\s*:\s*$/i;
const ORIGINAL = /^\s*-{2,}\s*(?:Original Message|Oorspronkelijk bericht)\s*-{2,}/i;

/** The text without the quoted history below it, but never empty because of that. */
export function cutQuoted(text: string): string {
	const lines = text.split(/\r?\n/);
	const quoteFrom = lines.findIndex((line, index) => {
		if (ORIGINAL.test(line) || QUOTE_HEADER.test(line)) return true;
		// Gmail wraps a long "On … wrote:" over two or three lines.
		if (!/^\s*(?:On|Op)\s/i.test(line)) return false;
		return [2, 3].some((count) => QUOTE_HEADER.test(lines.slice(index, index + count).join(" ")));
	});
	const unquoted = (part: readonly string[]): string =>
		part
			.filter((line) => !line.startsWith(">"))
			.join("\n")
			.trim();
	const above = unquoted(quoteFrom < 0 ? lines : lines.slice(0, quoteFrom));
	if (above !== "") return above;
	// Answered below the quote: keep what isn't quoted, or else everything.
	return unquoted(lines.filter((line) => !QUOTE_HEADER.test(line) && !ORIGINAL.test(line))) || text.trim();
}

const FORWARDED = /^\s*-{2,}\s*(?:Forwarded message|Doorgestuurd bericht)\s*-{2,}/im;
const SIGNATURE = /^(?:--\s*|(?:Sent from my|Sent from|Verstuurd vanaf|Verzonden vanaf)\b.{0,60})$/im;

/** His own words of a mail or chat message he sent: without what he forwarded, and without a signature. */
export function ownWords(text: string): string {
	const ends = [FORWARDED, SIGNATURE].map((end) => text.search(end)).filter((at) => at >= 0);
	return text.slice(0, ends.length === 0 ? undefined : Math.min(...ends)).trim();
}

/** The words of a text without layout, markdown marks or capitals: what stays the same when a service reformats it. */
export function plainWords(text: string): string {
	return text
		.replace(/\[([^\]\n]*)\]\([^)\s]*\)/g, "$1")
		.replace(/^[ \t]*(?:(?:[-*+•>]|#{1,6}|\d{1,3}[.)])[ \t]+)+/gm, "")
		.replace(/[*_`~\\\u200b\ufeff]/g, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

/** The same words. */
export const sameWords = (one: string, other: string): boolean => plainWords(one) === plainWords(other);

/**
 * Whether a mail draft is ours: our words, or our words followed by more (a signature, the quoted mail) from a new line
 * on. A longer sentence of his own that only begins like ours isn't ours.
 */
export function startsWithWords(draft: string, ours: string): boolean {
	const wanted = plainWords(ours);
	if (wanted === "") return false;
	let have = "";
	for (const line of draft.split("\n")) {
		const words = plainWords(line);
		if (words === "") continue;
		have = have === "" ? words : `${have} ${words}`;
		if (have === wanted) return true;
		if (have.length > wanted.length) return false;
	}
	return plainWords(draft) === wanted;
}

// Addresses

type Person = { readonly name: string; readonly address: string };

/** The people of a header like `"Doe, John" <a@b>, c@d`; entries without an address are left out. */
export function parseAddresses(list: string): Person[] {
	const entries: string[] = [];
	let entry = "";
	let quoted = false;
	let angle = false;
	let comment = 0;
	for (let at = 0; at < list.length; at++) {
		const char = list[at] as string;
		if (char === "\\" && (quoted || comment > 0)) {
			entry += char + (list[++at] ?? "");
			continue;
		}
		if (char === '"' && comment === 0) quoted = !quoted;
		else if (!quoted && char === "(") comment++;
		else if (!quoted && char === ")" && comment > 0) comment--;
		else if (!quoted && comment === 0 && char === "<") angle = true;
		else if (!quoted && comment === 0 && char === ">") angle = false;
		if (!quoted && !angle && comment === 0 && (char === "," || char === ";")) {
			entries.push(entry);
			entry = "";
		} else entry += char;
	}
	entries.push(entry);
	return entries.flatMap((raw) => {
		const bracketed = /^(.*)<([^<>]*)>[^<>]*$/s.exec(raw);
		const address = (
			bracketed === null ? raw.replace(/\([^()]*\)/g, "").replace(/^[^@"]*:/, "") : bracketed[2]!
		).trim();
		if (!/^[^\s@<>"]+@[^\s@<>"]+$/.test(address)) return [];
		let name = (bracketed?.[1] ?? "").trim();
		// A group's name in front of its first member.
		if (!name.startsWith('"')) name = name.replace(/^[^"]*:/, "").trim();
		if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replace(/\\(.)/g, "$1");
		return [{ name: name.trim(), address }];
	});
}

const written = ({ name, address }: Person): string => {
	if (name === "" || name === address) return address;
	const safe = /[(),.:;<>@[\]\\"]/.test(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : name;
	return `${safe} <${address}>`;
};

const isOwn = (person: Person): boolean => OWN.has(person.address.toLowerCase());

/** Without his own addresses and doubles, and without those already in `taken`. */
function others(people: readonly Person[], taken: Set<string>): Person[] {
	return people.filter((person) => {
		const address = person.address.toLowerCase();
		if (isOwn(person) || taken.has(address)) return false;
		taken.add(address);
		return true;
	});
}

// Mails

type Mail = {
	readonly id: string;
	readonly labels: ReadonlySet<string>;
	readonly at: number;
	readonly from: Person;
	readonly subject: string;
	readonly header: (name: string) => string;
	readonly raw: Readonly<Record<string, unknown>>;
};

function mailOf(raw: unknown): Mail {
	if (!isRecord(raw)) throw changed();
	const id = raw.messageId;
	const at = Date.parse(str(raw.messageTimestamp));
	const labels = raw.labelIds ?? [];
	if (typeof id !== "string" || id === "" || Number.isNaN(at) || !Array.isArray(labels)) throw changed();
	const payload = isRecord(raw.payload) ? raw.payload : {};
	const headers = new Map<string, string>();
	for (const header of Array.isArray(payload.headers) ? payload.headers : []) {
		if (!isRecord(header)) continue;
		const name = str(header.name).toLowerCase();
		if (!headers.has(name)) headers.set(name, str(header.value));
	}
	const header = (name: string): string => headers.get(name.toLowerCase()) ?? "";
	const sender = header("From") || str(raw.sender);
	return {
		id,
		labels: new Set(labels.filter((label): label is string => typeof label === "string")),
		at,
		from: parseAddresses(sender)[0] ?? { name: sender, address: "" },
		subject: str(raw.subject) || header("Subject"),
		header,
		raw,
	};
}

const isDraft = (mail: Mail): boolean => mail.labels.has("DRAFT");
const isMine = (mail: Mail): boolean => mail.labels.has("SENT") || isOwn(mail.from);

/** The first part of this kind, decoded; `""` without one. */
function partText(part: unknown, mimeType: string, depth = 0): string {
	if (!isRecord(part) || depth > 8) return "";
	const body = part.body;
	if (str(part.mimeType).toLowerCase() === mimeType && isRecord(body) && str(body.data) !== "")
		return Buffer.from(str(body.data), "base64url").toString("utf8");
	for (const child of Array.isArray(part.parts) ? part.parts : []) {
		const text = partText(child, mimeType, depth + 1);
		if (text !== "") return text;
	}
	return "";
}

const partsText = (mail: Mail): string =>
	partText(mail.raw.payload, "text/plain") || htmlToText(partText(mail.raw.payload, "text/html"));

/** What a message says, without the quoted history. */
function textOf(mail: Mail): string {
	const preview = isRecord(mail.raw.preview) ? str(mail.raw.preview.body) : "";
	let text = str(mail.raw.messageText).trim() || partsText(mail).trim() || preview.trim();
	if (looksLikeHtml(text)) text = htmlToText(text);
	const attached = Array.isArray(mail.raw.attachmentList) && mail.raw.attachmentList.length > 0;
	const said = cutQuoted(text).replace(/\n{3,}/g, "\n\n");
	return kept(said) || (attached ? "[file]" : "[no text]");
}

/** A draft's whole text. From its parts first: they keep the lines that tell our words from the signature. */
function draftText(mail: Mail): string {
	const text = partsText(mail).trim() || str(mail.raw.messageText).trim();
	return looksLikeHtml(text) ? htmlToText(text) : text;
}

// The mailbox

const mailboxOf = (name: string): Mailbox => {
	const mailbox = MAILBOXES.find((one) => one === name);
	if (mailbox === undefined) throw new PlaceError("failed", "Not one of the mailboxes");
	return mailbox;
};

const linkOf = (mailbox: Mailbox, threadId: string): string =>
	`https://mail.google.com/mail/?authuser=${mailbox}#all/${encodeURIComponent(threadId)}`;

async function ask(
	mailbox: Mailbox,
	action: ComposioAction,
	args: Readonly<Record<string, unknown>>,
	signal: AbortSignal,
): Promise<Record<string, unknown>> {
	const [first, second] = MAIL_ACCOUNTS[mailbox];
	try {
		return await callComposio(action, first, args, signal);
	} catch (error) {
		if (second === undefined || !(error instanceof PlaceError) || error.kind !== "sign-in") throw error;
		return await callComposio(action, second, args, signal);
	}
}

/** A whole conversation, oldest first, without what is in the bin or spam. */
async function thread(mailbox: Mailbox, threadId: string, signal: AbortSignal): Promise<Mail[]> {
	const mails: Mail[] = [];
	let token = "";
	for (let page = 0; ; page++) {
		// The newest messages come last: judged from a part of it, he would seem to owe an answer he gave.
		if (page === MAX_THREAD_PAGES) throw new PlaceError("failed", "A mail conversation is too long to read");
		const args = token === "" ? { thread_id: threadId } : { thread_id: threadId, page_token: token };
		const data = await ask(mailbox, "GMAIL_FETCH_MESSAGE_BY_THREAD_ID", args, signal);
		if (!Array.isArray(data.messages)) throw changed();
		mails.push(...data.messages.map(mailOf));
		token = str(data.nextPageToken) || str(data.next_page_token);
		if (token === "") break;
	}
	return mails.filter((mail) => !mail.labels.has("TRASH") && !mail.labels.has("SPAM")).sort((a, b) => a.at - b.at);
}

type Waiting = { readonly conversation: Conversation; readonly since: number };

/** The newest of `mails`, which holds no draft, as messages. */
const messagesOf = (mails: readonly Mail[]): Message[] =>
	mails.slice(-MAX_MESSAGES).map((mail) => ({
		id: mail.id,
		mine: isMine(mail),
		who: isMine(mail) ? "You" : mail.from.name || mail.from.address,
		text: textOf(mail),
		at: mail.at,
	}));

/** The conversation if someone else spoke last, with the time they started waiting. */
function waiting(mailbox: Mailbox, threadId: string, mails: readonly Mail[]): Waiting | undefined {
	const real = mails.filter((mail) => !isDraft(mail));
	const newest = real.at(-1);
	if (newest === undefined || isMine(newest)) return undefined;
	const mineAt = real.findLastIndex(isMine);
	const taken = new Set<string>();
	const replyTo = parseAddresses(newest.header("Reply-To")).filter((person) => !isOwn(person));
	const first = others(replyTo.length > 0 ? replyTo : [newest.from], taken).filter((person) => person.address !== "");
	const to = [...first, ...others(parseAddresses(newest.header("To") || str(newest.raw.to)), taken)];
	const cc = others(parseAddresses(newest.header("Cc")), taken);
	return {
		since: (real[mineAt + 1] ?? newest).at,
		conversation: {
			place: mailbox,
			account: mailbox,
			key: threadId,
			who: newest.from.name || newest.from.address,
			subject: newest.subject,
			link: linkOf(mailbox, threadId),
			to: to.map(written),
			cc: cc.map(written),
			version: newest.id,
			messages: messagesOf(real),
			bulk:
				newest.header("List-Unsubscribe") !== "" ||
				newest.header("List-Id") !== "" ||
				/^\s*(bulk|list)\b/i.test(newest.header("Precedence")),
			mention: "",
			mailId: newest.header("Message-ID").trim(),
		},
	};
}

/** The threads with unread mail, each with its newest listed message. */
async function listed(mailbox: Mailbox, signal: AbortSignal): Promise<Map<string, { id: string; at: number }>> {
	const threads = new Map<string, { id: string; at: number }>();
	let token = "";
	for (let page = 0; page < MAX_PAGES; page++) {
		const args = {
			query: QUERY,
			verbose: false,
			max_results: PAGE_SIZE,
			...(token === "" ? {} : { page_token: token }),
		};
		const data = await ask(mailbox, "GMAIL_FETCH_EMAILS", args, signal);
		if (!Array.isArray(data.messages)) throw changed();
		for (const raw of data.messages) {
			const mail = mailOf(raw);
			const threadId = str(mail.raw.threadId);
			if (threadId === "") throw changed();
			if (isDraft(mail)) continue;
			const newest = threads.get(threadId);
			if (newest === undefined || mail.at > newest.at) threads.set(threadId, { id: mail.id, at: mail.at });
		}
		token = str(data.nextPageToken);
		if (token === "") break;
	}
	return threads;
}

/** A conversation he spoke last in, with the newest message the list of unread mail showed of it. */
export type Handled = { readonly key: string; readonly version: string };

/**
 * The unread conversations of a mailbox where someone waits and that are new, or have a newer message than `known`
 * (thread id to newest message id) says. They are read newest first until the mailbox's limit is found or 40 are read;
 * `left` counts those not read yet. `handled`: the ones read that he answered. Given back in `known`, they are not read
 * again until something new shows.
 */
export async function check(
	mailbox: Mailbox,
	known: ReadonlyMap<string, string>,
	signal: AbortSignal,
): Promise<Found & { readonly handled: readonly Handled[] }> {
	mailboxOf(mailbox);
	const unread = [...(await listed(mailbox, signal))]
		.filter(([threadId, newest]) => known.get(threadId) !== newest.id)
		.sort(([, a], [, b]) => b.at - a.at);
	const limit = limitOf(mailbox);
	const found: Waiting[] = [];
	const handled: Handled[] = [];
	const failed: unknown[] = [];
	let next = 0;
	while (next < unread.length && next < MAX_READS && found.length < limit) {
		// Never more at once than could still be taken.
		const batch = unread.slice(next, next + Math.min(AT_ONCE, limit - found.length, MAX_READS - next));
		next += batch.length;
		const results = await eachOf(batch, AT_ONCE, async ([threadId, newest]) => {
			let mails: Mail[];
			try {
				mails = await thread(mailbox, threadId, signal);
			} catch (error) {
				// Removed since the list: nothing waits there.
				if (error instanceof NotThere) return;
				throw error;
			}
			const one = waiting(mailbox, threadId, mails);
			if (one !== undefined) {
				if (known.get(threadId) !== one.conversation.version) found.push(one);
			} else if (mails.some((mail) => !isDraft(mail))) handled.push({ key: threadId, version: newest.id });
		});
		signal.throwIfAborted();
		for (const result of results) if (result.status === "rejected") failed.push(result.reason);
		const signIn = failed.find((error) => error instanceof PlaceError && error.kind === "sign-in");
		if (signIn !== undefined) throw signIn;
	}
	if (next > 0 && failed.length === next) throw failed[0];
	return {
		conversations: found.sort((a, b) => a.since - b.since).map((one) => one.conversation),
		left: unread.length - next + failed.length,
		handled,
	};
}

/** A conversation read again. */
export async function read(address: Address, signal: AbortSignal): Promise<Reading> {
	const mailbox = mailboxOf(address.account);
	let mails: Mail[];
	try {
		mails = await thread(mailbox, address.key, signal);
	} catch (error) {
		if (error instanceof NotThere) return { kind: "gone", messages: [] };
		throw error;
	}
	if (mails.every(isDraft)) return { kind: "gone", messages: [] };
	const found = waiting(mailbox, address.key, mails);
	if (found === undefined) return { kind: "answered", messages: messagesOf(mails.filter((mail) => !isDraft(mail))) };
	// Archived: he put it away.
	if (!mails.some((mail) => !isDraft(mail) && mail.labels.has("INBOX")))
		return { kind: "gone", messages: found.conversation.messages };
	const draft = mails.findLast(isDraft);
	return {
		kind: "waiting",
		conversation: found.conversation,
		draft: draft === undefined ? "" : cutQuoted(draftText(draft)),
	};
}

type Listed = { readonly id: string; readonly messageId: string; readonly threadId: string };

/** The drafts of one page of Gmail's list; with details, as without them it may only give the drafts' own ids. */
async function draftsPage(
	mailbox: Mailbox,
	token: string,
	signal: AbortSignal,
): Promise<{ readonly drafts: readonly Listed[]; readonly next: string }> {
	const args = { max_results: 50, verbose: true, ...(token === "" ? {} : { page_token: token }) };
	const data = await ask(mailbox, "GMAIL_LIST_DRAFTS", args, signal);
	if (!Array.isArray(data.drafts)) throw changed();
	const drafts = data.drafts.filter(isRecord).map((raw) => {
		const message = isRecord(raw.message) ? raw.message : {};
		return {
			id: str(raw.id) || str(raw.draft_id),
			messageId: str(message.id) || str(message.messageId),
			threadId: str(message.threadId) || str(message.thread_id) || str(raw.threadId) || str(raw.thread_id),
		};
	});
	return { drafts, next: str(data.next_page_token) };
}

/** The draft in Gmail's list of drafts that `is` picks; best effort, as only the draft's id comes from there. */
async function inDrafts(
	mailbox: Mailbox,
	is: (draft: Listed) => boolean,
	signal: AbortSignal,
): Promise<Listed | undefined> {
	let token = "";
	try {
		for (let page = 0; page < 3; page++) {
			const { drafts, next } = await draftsPage(mailbox, token, signal);
			const draft = drafts.find(is);
			if (draft !== undefined) return draft;
			token = next;
			if (token === "") break;
		}
	} catch {
		signal.throwIfAborted();
	}
	return undefined;
}

const addresses = (list: readonly string[]): string =>
	list
		.flatMap(parseAddresses)
		.map((person) => person.address.toLowerCase())
		.sort()
		.join(" ");

/** Our draft as it is in the conversation: saved if it goes to the people shown. */
async function judged(
	mailbox: Mailbox,
	conversation: Conversation,
	mine: Mail,
	created: string,
	signal: AbortSignal,
): Promise<Saved> {
	const to = addresses([mine.header("To") || str(mine.raw.to)]);
	if (to !== addresses(conversation.to) || addresses([mine.header("Cc")]) !== addresses(conversation.cc))
		return { kind: "wrong", why: "The draft goes to other people than shown", link: conversation.link };
	if (created !== "") return { kind: "saved", draft: created };
	const found = await inDrafts(
		mailbox,
		(draft) => draft.messageId === mine.id || draft.threadId === conversation.key,
		signal,
	);
	return { kind: "saved", draft: found?.id ?? "" };
}

/**
 * Saves `text` as a draft reply in the conversation, to the people it names. The caller has just read it again and
 * compared the version. A draft with these words there already counts as saved, so trying again never makes two.
 */
export async function saveDraft(conversation: Conversation, text: string, signal: AbortSignal): Promise<Saved> {
	const mailbox = mailboxOf(conversation.account);
	const [recipient, ...more] = conversation.to;
	if (plainWords(text) === "") throw new PlaceError("failed", "There is nothing to save");
	if (recipient === undefined) throw new PlaceError("failed", "There is no address to reply to");
	const drafts = async (): Promise<Mail[]> => (await thread(mailbox, conversation.key, signal)).filter(isDraft);
	const ourOwn = (mails: readonly Mail[]): Mail | undefined =>
		mails.find((mail) => startsWithWords(draftText(mail), text));

	const before = await drafts();
	if (before.length > 0) {
		const mine = ourOwn(before);
		return mine === undefined ? { kind: "occupied" } : judged(mailbox, conversation, mine, "", signal);
	}
	let data: Record<string, unknown>;
	try {
		data = await ask(
			mailbox,
			"GMAIL_CREATE_EMAIL_DRAFT",
			{
				// No subject: with one, Gmail starts a new conversation.
				thread_id: conversation.key,
				recipient_email: recipient,
				extra_recipients: more,
				cc: conversation.cc,
				body: text,
				is_html: false,
				include_signature: true,
				// Of the date above the quoted mail, which is in UTC otherwise.
				timezone: timeZone(),
			},
			signal,
		);
	} catch (error) {
		signal.throwIfAborted();
		// It may have been made all the same.
		const mine = ourOwn(await drafts().catch(() => []));
		if (mine === undefined) throw error;
		return judged(mailbox, conversation, mine, "", signal);
	}
	const inner = isRecord(data.response_data) ? data.response_data : data;
	const created = str(inner.id) || str(inner.draft_id);
	const after = await drafts();
	const mine = ourOwn(after);
	if (mine !== undefined) return judged(mailbox, conversation, mine, created, signal);
	if (after.length > 0)
		return { kind: "wrong", why: "The draft in this conversation has other words", link: conversation.link };
	const stray = created === "" ? undefined : await inDrafts(mailbox, (draft) => draft.id === created, signal);
	if (stray !== undefined && stray.threadId !== "" && stray.threadId !== conversation.key)
		return {
			kind: "wrong",
			why: "Gmail put the draft in a new mail instead of this conversation",
			link: linkOf(mailbox, stray.threadId),
		};
	return {
		kind: "wrong",
		why: "The draft isn't in this conversation",
		link: `https://mail.google.com/mail/?authuser=${mailbox}#drafts`,
	};
}
