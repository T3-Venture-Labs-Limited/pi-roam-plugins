// Beeper Desktop's local API: the chats where someone waits for him, one read again, a draft saved in one and one
// opened on the laptop. One function makes every request and lets through only those; a chat is never read, marked,
// sent to or archived from here. The key comes from fnox when it is needed and is only held in memory.

import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { beeperUrl, fnoxPath } from "../env.ts";
import { FNOX_ARGS, INSTAGRAM } from "../profile.ts";
import { NotThere } from "./composio.ts";
import { htmlToText, looksLikeHtml, plainWords, sameWords } from "./gmail.ts";
import { eachOf, run } from "./run.ts";
import {
	type Address,
	type Conversation,
	type Found,
	kept,
	type Message,
	PlaceError,
	type PlaceId,
	type Reading,
	type Saved,
} from "./types.ts";

/** Beeper's names of the networks this plugin knows; any other network is ignored. */
const NETWORKS: Readonly<Record<string, PlaceId>> = {
	whatsapp: "whatsapp",
	linkedin: "linkedin",
	x: "x",
	twitter: "x",
	"twitter/x": "x",
	slack: "slack",
	instagram: "instagram",
};
/** The networks as he reads them. */
const NAMES: Readonly<Partial<Record<PlaceId, string>>> = {
	whatsapp: "WhatsApp",
	linkedin: "LinkedIn",
	x: "X",
	slack: "Slack",
	instagram: "Instagram",
};
/** What an account's status other than `connected` asks of him; any other status, that it is connected again. */
const AILMENTS: Readonly<Record<string, string>> = {
	connecting: "is still connecting in Beeper",
	backfilling: "is still loading its messages in Beeper",
	attention_required: "needs your attention in Beeper",
	disabled: "is switched off in Beeper",
};
const PAGE_SIZE = 100;
const MAX_CHATS = 400;
const MAX_MESSAGES = 8;
const AT_ONCE = 4;
const LIMIT = 12;
const TIMEOUT_MS = 20_000;
const MAX_ANSWER = 20 * 1024 * 1024;
/** How long a written draft gets to show. */
const SHOWS_MS = 10_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const changed = (): PlaceError => new PlaceError("failed", "Beeper answered in a form this plugin doesn't know");

// The one road to Beeper

/** Beeper refused a change because of what is there. */
class Conflict extends PlaceError {
	readonly draft: boolean;
	constructor(draft: boolean) {
		super("failed", "Beeper refused the change");
		this.draft = draft;
	}
}

type Method = "GET" | "PATCH" | "POST";

const onlyKey = (value: unknown, key: string): value is Record<string, unknown> =>
	isRecord(value) && Object.keys(value).length === 1 && Object.hasOwn(value, key);

/** The allowed requests, all of them. */
function allowed(method: string, path: string, body: unknown): boolean {
	const chat = /^\/v1\/chats\/([^/?#]+)(\/messages)?$/.exec(path);
	// `search` and `start` are other endpoints, and dots would walk up the path.
	const id = chat !== null && !/^(?:search|start|(?:\.|%2e){1,2})$/i.test(chat[1] as string);
	if (method === "GET")
		return body === undefined && (path === "/v1/accounts" || path === "/v1/chats" || (chat !== null && id));
	if (method === "PATCH") {
		if (chat === null || !id || chat[2] !== undefined || !onlyKey(body, "draft")) return false;
		const draft = body.draft;
		return onlyKey(draft, "text") && typeof draft.text === "string" && draft.text !== "";
	}
	if (method === "POST") return path === "/v1/focus" && onlyKey(body, "chatID") && typeof body.chatID === "string";
	return false;
}

let token: string | undefined;

async function key(signal: AbortSignal): Promise<string> {
	if (token !== undefined) return token;
	const unreadable = new PlaceError("sign-in", "Beeper's key could not be read from fnox");
	let value: string;
	try {
		const ran = await run(fnoxPath(), [...FNOX_ARGS, "get", "BEEPER_ACCESS_TOKEN"], {
			signal,
			timeoutMs: TIMEOUT_MS,
			// Away from any project's own fnox.toml.
			cwd: homedir(),
		});
		value = ran.code === 0 ? ran.stdout.trim() : "";
	} catch {
		signal.throwIfAborted();
		throw unreadable;
	}
	if (value === "" || /\s/.test(value)) throw unreadable;
	token = value;
	return value;
}

/** Whether nothing is listening, or it stopped while we asked. */
function isClosed(error: unknown, depth = 0): boolean {
	if (!isRecord(error) && !(error instanceof Error)) return false;
	const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
	if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "UND_ERR_SOCKET") return true;
	if (depth > 3) return false;
	return isClosed(cause, depth + 1) || (Array.isArray(errors) && errors.some((one) => isClosed(one, depth + 1)));
}

/** A request to Beeper: its JSON answer. Anything not on the list above is refused before it leaves. */
export async function beeperRequest(
	method: Method,
	path: string,
	signal: AbortSignal,
	options: { readonly query?: URLSearchParams; readonly body?: unknown } = {},
): Promise<unknown> {
	const { query, body } = options;
	if (!allowed(method, path, body)) throw new PlaceError("failed", "That is not something this plugin may do");
	const url = `${beeperUrl().replace(/\/+$/, "")}${path}${query === undefined ? "" : `?${query}`}`;
	for (let again = false; ; again = true) {
		const bearer = await key(signal);
		const headers: Record<string, string> = { authorization: `Bearer ${bearer}` };
		if (body !== undefined) headers["content-type"] = "application/json";
		let status: number;
		let text: string;
		try {
			const response = await fetch(url, {
				method,
				headers,
				body: body === undefined ? null : JSON.stringify(body),
				signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
				// The key goes nowhere else.
				redirect: "error",
			});
			status = response.status;
			if (Number(response.headers.get("content-length")) > MAX_ANSWER) throw changed();
			text = await response.text();
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof PlaceError) throw error;
			if (isClosed(error)) throw new PlaceError("closed", "Beeper is closed");
			const late = error instanceof Error && error.name === "TimeoutError";
			throw new PlaceError("failed", late ? "Beeper did not answer in time" : "Beeper could not be reached");
		}
		if (status === 401) {
			if (token === bearer) token = undefined;
			if (again) throw new PlaceError("sign-in", "Beeper refused the key");
			continue;
		}
		if (status === 404) throw new NotThere("That chat isn't there any more");
		if (status === 409 || status === 422) throw new Conflict(/draft/i.test(text));
		if (status < 200 || status > 299) throw new PlaceError("failed", `Beeper answered with an error (${status})`);
		try {
			return JSON.parse(text);
		} catch {
			throw changed();
		}
	}
}

const chatPath = (id: string): string => `/v1/chats/${encodeURIComponent(id)}`;

// Accounts and chats

type Accounts = {
	/** Every account Beeper has. */
	readonly all: ReadonlySet<string>;
	/** The accounts that may be read, with their place. */
	readonly places: ReadonlyMap<string, PlaceId>;
	/** Instagram accounts left alone, by name. */
	readonly skipped: readonly string[];
	/** The readable accounts that aren't connected. */
	readonly trouble: readonly Trouble[];
	/** Who he is on each readable account: what a mention of him names. */
	readonly me: ReadonlyMap<string, Me>;
};

type Me = { readonly id: string; readonly names: readonly string[] };

/** A network of which an account isn't connected, so a check of it may miss messages. */
export type Trouble = { readonly place: PlaceId; readonly why: string };

async function accounts(signal: AbortSignal): Promise<Accounts> {
	const answer = await beeperRequest("GET", "/v1/accounts", signal);
	if (!Array.isArray(answer)) throw changed();
	const all = new Set<string>();
	const places = new Map<string, PlaceId>();
	const skipped: string[] = [];
	const ailing: { place: PlaceId; who: string; status: string }[] = [];
	const me = new Map<string, Me>();
	for (const raw of answer) {
		if (!isRecord(raw) || typeof raw.accountID !== "string" || typeof raw.status !== "string") throw changed();
		const id = raw.accountID;
		all.add(id);
		const place = NETWORKS[str(raw.network).toLowerCase()];
		if (place === undefined) continue;
		const user = isRecord(raw.user) ? raw.user : {};
		const username = str(user.username).replace(/^@/, "");
		if (place === "instagram" && username !== INSTAGRAM) {
			skipped.push(username || str(user.fullName) || id);
			continue;
		}
		places.set(id, place);
		const full = str(user.fullName);
		me.set(id, {
			id: str(user.id),
			names: [full, full.split(" ")[0] ?? "", username].filter(Boolean).map((name) => name.toLowerCase()),
		});
		if (raw.status !== "connected")
			ailing.push({ place, who: str(user.fullName) || username || id, status: raw.status });
	}
	const several = (place: PlaceId): boolean => [...places.values()].filter((one) => one === place).length > 1;
	const trouble = ailing.map(({ place, who, status }) => ({
		place,
		// Which one, when the network has more than one account.
		why: `${NAMES[place]}${several(place) ? ` (${who})` : ""} ${AILMENTS[status] ?? "needs to be connected again in Beeper"}`,
	}));
	return { all, places, skipped, trouble, me };
}

type Chat = {
	readonly id: string;
	readonly account: string;
	readonly title: string;
	readonly group: boolean;
	readonly unread: boolean;
	readonly mentioned: boolean;
	/** The sort key of the last message he read. */
	readonly lastRead: string;
	readonly muted: boolean;
	readonly archived: boolean;
	/** The draft as plain text; `[attachment]` for one without words. */
	readonly draft: string;
	/** The merged chat it is a member of. */
	readonly mergedInto: string;
	/** A merged chat itself: it holds no messages. */
	readonly merged: boolean;
	/** A merged chat's member chats. */
	readonly members: readonly string[];
	/** His ids among the participants given, and whether some weren't given. */
	readonly self: readonly string[];
	readonly moreParticipants: boolean;
};

/** Beeper's rich text as plain text. */
const plain = (text: string): string =>
	looksLikeHtml(text) || /&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/i.test(text) ? htmlToText(text) : text;

function chatOf(raw: unknown): Chat {
	if (
		!isRecord(raw) ||
		typeof raw.id !== "string" ||
		typeof raw.accountID !== "string" ||
		typeof raw.title !== "string" ||
		(raw.type !== "single" && raw.type !== "group") ||
		typeof raw.unreadCount !== "number"
	)
		throw changed();
	let draft = "";
	const there = raw.draft;
	if (isRecord(there)) {
		if (typeof there.text !== "string") throw changed();
		const attached = isRecord(there.attachments) && Object.keys(there.attachments).length > 0;
		draft = [plain(there.text).trim(), attached ? "[attachment]" : ""].filter(Boolean).join(" ");
	}
	const merge = isRecord(raw.merge) ? raw.merge : undefined;
	if (merge !== undefined && !Array.isArray(merge.chatIDs)) throw changed();
	const participants = isRecord(raw.participants) ? raw.participants : {};
	const listed = Array.isArray(participants.items) ? participants.items : [];
	return {
		id: raw.id,
		account: raw.accountID,
		title: raw.title,
		group: raw.type === "group",
		unread: raw.unreadCount > 0 || raw.isMarkedUnread === true,
		mentioned: Number(raw.unreadMentionsCount ?? 0) > 0,
		lastRead: str(raw.lastReadMessageSortKey),
		muted: raw.isMuted === true,
		archived: raw.isArchived === true,
		draft,
		mergedInto: str(raw.mergedIntoChatID),
		merged: merge !== undefined,
		members: ((merge?.chatIDs as unknown[] | undefined) ?? []).filter((id): id is string => typeof id === "string"),
		self: listed.filter(isRecord).flatMap((one) => (one.isSelf === true ? [str(one.id)] : [])),
		moreParticipants: participants.hasMore === true,
	};
}

const isBot = (chat: Chat): boolean => /\(bot\)/i.test(chat.title);
/** Out of sight by his own choice, or a bot. */
const isQuiet = (chat: Chat): boolean => chat.muted || chat.archived || isBot(chat);
/** His rules: unread, not muted, archived or a bot, and a group only when he is mentioned. */
const wanted = (chat: Chat): boolean => chat.unread && !isQuiet(chat) && (!chat.group || chat.mentioned);

/** The newest chats of these accounts, at most 400. Rows of other accounts are dropped unread. */
async function chats(ids: ReadonlySet<string>, signal: AbortSignal): Promise<Chat[]> {
	const found: Chat[] = [];
	let cursor = "";
	let seen = 0;
	while (ids.size > 0 && seen < MAX_CHATS) {
		const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
		for (const id of ids) query.append("accountIDs", id);
		if (cursor !== "") {
			query.set("cursor", cursor);
			query.set("direction", "before");
		}
		const answer = await beeperRequest("GET", "/v1/chats", signal, { query });
		if (!isRecord(answer) || !Array.isArray(answer.items) || typeof answer.hasMore !== "boolean") throw changed();
		for (const raw of answer.items.slice(0, MAX_CHATS - seen)) {
			if (!isRecord(raw) || typeof raw.accountID !== "string") throw changed();
			// A merged chat is kept for its own flags only; it is never asked for.
			if (ids.has(raw.accountID) || isRecord(raw.merge)) found.push(chatOf(raw));
		}
		seen += answer.items.length;
		const next = str(answer.oldestCursor);
		if (!answer.hasMore || next === "" || next === cursor) break;
		cursor = next;
	}
	return found;
}

// Messages

const WORDS: Readonly<Record<string, string>> = {
	IMAGE: "[picture]",
	VIDEO: "[video]",
	VOICE: "[voice message]",
	AUDIO: "[audio]",
	FILE: "[file]",
	STICKER: "[sticker]",
	LOCATION: "[location]",
};

type Said = Message & { readonly order: string };

function messageOf(raw: Readonly<Record<string, unknown>>, title: string): Said {
	const at = Date.parse(str(raw.timestamp));
	if (typeof raw.id !== "string" || Number.isNaN(at)) throw changed();
	const mine = raw.isSender === true;
	const attached = Array.isArray(raw.attachments) && raw.attachments.length > 0;
	const text = plain(str(raw.text)).trim() || (WORDS[str(raw.type)] ?? (attached ? "[file]" : "[message]"));
	return {
		id: raw.id,
		mine,
		who: mine ? "You" : str(raw.senderName) || title,
		text: kept(text),
		at,
		order: str(raw.sortKey),
	};
}

/** Whether someone else's message mentions him: by an id of his, everyone, or in an old message by the words. */
function mentionsHim(raw: Readonly<Record<string, unknown>>, ids: ReadonlySet<string>, me: Me | undefined): boolean {
	if (raw.isSender === true) return false;
	const { mentions } = raw;
	if (Array.isArray(mentions)) return mentions.some((id) => id === "@room" || ids.has(str(id)));
	const text = plain(str(raw.text)).toLowerCase();
	return /(^|\s)@room\b/.test(text) || (me?.names ?? []).some((name) => text.includes(`@${name}`));
}

type Talk = {
	readonly chat: Chat;
	readonly messages: readonly Message[];
	/** The message that mentions him, in a group. */
	readonly mention: string;
	/** He wrote after it: the group went on, but he has answered. */
	readonly answered: boolean;
};

/** Which of two sort keys comes first: as numbers where they are numbers. */
const bySortKey = (a: string, b: string): number => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** Whether a message is someone else's that he hasn't read, as far as Beeper tells. */
const isUnread = (raw: Readonly<Record<string, unknown>>, chat: Chat): boolean =>
	raw.isSender !== true &&
	(raw.isUnread === true ||
		(raw.isUnread !== false && chat.lastRead !== "" && bySortKey(str(raw.sortKey), chat.lastRead) > 0));

/**
 * The newest messages of a chat, oldest first, at most 8. Deleted ones, reactions and notices are no messages. In a
 * group it looks further back for the message that mentions him, which is then among the ones given.
 */
async function messages(chat: Chat, me: Me | undefined, signal: AbortSignal): Promise<Talk> {
	const found: { said: Said; raw: Record<string, unknown> }[] = [];
	const ids = new Set([me?.id ?? "", ...chat.self].filter(Boolean));
	/** Where the oldest unread one is, and the newest that mentions him; -1 without one. */
	let unread = -1;
	let mentioned = -1;
	let cursor = "";
	// Older pages only when the newest holds nothing that counts, or the mention is still to be found.
	for (let page = 0; page < (chat.group ? 5 : 3); page++) {
		if (found.length > 0 && (!chat.group || mentioned >= 0)) break;
		const query = new URLSearchParams({ limit: String(MAX_MESSAGES) });
		if (cursor !== "") {
			query.set("cursor", cursor);
			query.set("direction", "before");
		}
		const answer = await beeperRequest("GET", `${chatPath(chat.id)}/messages`, signal, { query });
		if (!isRecord(answer) || !Array.isArray(answer.items)) throw changed();
		for (const raw of answer.items) {
			if (!isRecord(raw)) throw changed();
			const type = str(raw.type);
			if (raw.isDeleted === true || raw.isHidden === true || type === "REACTION" || type === "NOTICE") continue;
			found.push({ said: messageOf(raw, chat.title), raw });
			if (raw.isSender === true && str(raw.senderID) !== "") ids.add(str(raw.senderID));
		}
		found.sort((a, b) => a.said.at - b.said.at || bySortKey(a.said.order, b.said.order));
		if (chat.group) {
			unread = found.findIndex(({ raw }) => isUnread(raw, chat));
			// While Beeper counts an unread mention, one he has read already isn't it.
			mentioned = found.findLastIndex(
				({ raw }, at) => (!chat.mentioned || at >= unread) && mentionsHim(raw, ids, me),
			);
		}
		cursor = str(answer.oldestCursor);
		if (answer.hasMore !== true || cursor === "") break;
	}
	// Beeper counts a mention that can't be told here: its word stands, from the oldest unread message on.
	if (chat.mentioned && chat.group && mentioned < 0) mentioned = unread >= 0 ? unread : found.length - 1;
	const newest = found.slice(-MAX_MESSAGES);
	const named = found[mentioned];
	const kept = named === undefined || newest.includes(named) ? newest : [named, ...newest.slice(1)];
	return {
		chat,
		mention: named?.said.id ?? "",
		answered: named !== undefined && found.slice(mentioned + 1).some(({ said }) => said.mine),
		messages: kept.map(({ said: { id, mine, who, text, at } }) => ({ id, mine, who, text, at })),
	};
}

/** Of one person's merged chats (or the one chat), the one with the newest message. */
async function newestOf(members: readonly Chat[], known: Accounts, signal: AbortSignal): Promise<Talk | undefined> {
	let newest: Talk | undefined;
	for (let chat of members) {
		let talk: Talk;
		try {
			// A big group's list of participants may leave him out, and with him the id a mention of him names.
			if (chat.group && chat.self.length === 0 && chat.moreParticipants) chat = await chatAt(chat.id, signal, -1);
			talk = await messages(chat, known.me.get(chat.account), signal);
		} catch (error) {
			if (error instanceof NotThere) continue;
			throw error;
		}
		const at = talk.messages.at(-1)?.at;
		if (at !== undefined && (newest === undefined || at > newest.messages.at(-1)!.at)) newest = talk;
	}
	return newest;
}

/**
 * The member chats of a merged chat, of the accounts in `ids`. Beeper's list gives the merged chat alone, so those not
 * in `have` are asked for one by one. Whose a chat is shows only once asked for: another account's is dropped here.
 */
async function membersOf(
	whole: Chat,
	ids: ReadonlySet<string>,
	have: readonly Chat[],
	signal: AbortSignal,
): Promise<Chat[]> {
	const members = [...have];
	for (const id of whole.members) {
		if (members.some((one) => one.id === id)) continue;
		let chat: Chat;
		try {
			chat = await chatAt(id, signal, 0);
		} catch (error) {
			if (error instanceof NotThere) continue;
			throw error;
		}
		if (ids.has(chat.account)) members.push(chat);
	}
	return members;
}

const conversationOf = ({ chat, messages: said, mention }: Talk, place: PlaceId): Conversation => ({
	place,
	account: chat.account,
	key: chat.id,
	who: chat.title,
	subject: "",
	link: "",
	to: [],
	cc: [],
	version: said.at(-1)!.id,
	messages: said,
	bulk: false,
	mention,
	mailId: "",
});

/**
 * The chats of the places that are on where someone waits and that are new, or have a newer message than `known` (chat
 * id to newest message id) says. `skipped`: the Instagram accounts that are not read. `trouble`: accounts of the places
 * that are on which aren't connected; what Beeper still holds of them is read all the same.
 */
export async function check(
	on: ReadonlySet<PlaceId>,
	known: ReadonlyMap<string, string>,
	signal: AbortSignal,
): Promise<Found & { readonly skipped: readonly string[]; readonly trouble: readonly Trouble[] }> {
	const accountsNow = await accounts(signal);
	const { places, skipped, trouble: ailing } = accountsNow;
	const ids = new Set([...places].filter(([, place]) => on.has(place)).map(([id]) => id));
	const all = await chats(ids, signal);
	// One entry per person: merged chats together.
	const people = new Map<string, Chat[]>();
	const merged = new Map<string, Chat>();
	for (const chat of all) {
		if (chat.merged) merged.set(chat.id, chat);
		else {
			const id = chat.mergedInto || chat.id;
			people.set(id, [...(people.get(id) ?? []), chat]);
		}
	}
	for (const id of merged.keys()) if (!people.has(id)) people.set(id, []);
	const candidates = [...people].filter(([id, members]) => {
		const whole = merged.get(id);
		if (whole === undefined) return members.some(wanted);
		return !whole.muted && !whole.archived && (wanted(whole) || members.some(wanted));
	});
	const results = await eachOf(candidates, AT_ONCE, async ([id, listed]) => {
		const whole = merged.get(id);
		const members = whole === undefined ? listed : await membersOf(whole, ids, listed, signal);
		return newestOf(members, accountsNow, signal);
	});
	signal.throwIfAborted();
	const failed = results.filter((result) => result.status === "rejected").map((result) => result.reason as unknown);
	const trouble = failed.find((error) => error instanceof PlaceError && error.kind !== "failed");
	if (trouble !== undefined) throw trouble;
	if (candidates.length > 0 && failed.length === candidates.length) throw failed[0];

	const found = results.flatMap((result) => {
		if (result.status !== "fulfilled" || result.value === undefined) return [];
		const talk = result.value;
		const last = talk.messages.at(-1)!;
		if (last.mine || talk.answered || isQuiet(talk.chat) || known.get(talk.chat.id) === last.id) return [];
		const place = places.get(talk.chat.account)!;
		const rank = talk.chat.group ? 2 : place === "whatsapp" || place === "linkedin" ? 0 : 1;
		// They wait since the mention of him, or since their first message after his last one.
		const first =
			talk.messages.find((one) => one.id === talk.mention) ??
			talk.messages[talk.messages.findLastIndex((one) => one.mine) + 1]!;
		const since = first.at;
		return [{ rank, since, newest: last.at, conversation: conversationOf(talk, place) }];
	});
	// More than fit: the newest now, what has lain for months in later checks. Those taken show in his order.
	const taken = found.sort((a, b) => b.newest - a.newest).slice(0, LIMIT);
	taken.sort((a, b) => a.rank - b.rank || a.since - b.since);
	return {
		conversations: taken.map((one) => one.conversation),
		left: Math.max(0, found.length - LIMIT),
		skipped,
		trouble: ailing.filter((one) => on.has(one.place)),
	};
}

/** The account's place, if it may be read; undefined if it must be left alone. */
async function placeOf(address: Address, known: Accounts): Promise<PlaceId | undefined> {
	// Not there at all is Beeper's trouble (still starting, signed out), not the chat's: the item stays.
	if (!known.all.has(address.account)) throw new PlaceError("failed", "That account isn't in Beeper now");
	return known.places.get(address.account);
}

/** One chat; `participants`: how many of them to give (-1: all), Beeper's own number otherwise. */
const chatAt = async (id: string, signal: AbortSignal, participants?: number): Promise<Chat> => {
	const query =
		participants === undefined ? undefined : new URLSearchParams({ maxParticipantCount: String(participants) });
	return chatOf(await beeperRequest("GET", chatPath(id), signal, query === undefined ? {} : { query }));
};

const GONE = { kind: "gone", messages: [] } as const;

/**
 * A chat read again. A muted or archived one is `gone`: he put it away. For a person with merged chats the answer is
 * the member chat with the newest message, so the conversation's `key`, `account` and `place` can differ from the
 * address's.
 */
export async function read(address: Address, signal: AbortSignal): Promise<Reading> {
	const known = await accounts(signal);
	if ((await placeOf(address, known)) === undefined) return GONE;
	const ifThere = (id: string): Promise<Chat | undefined> =>
		chatAt(id, signal).catch((error: unknown) => {
			if (error instanceof NotThere) return undefined;
			throw error;
		});
	const chat = await ifThere(address.key);
	if (chat === undefined || !known.places.has(chat.account)) return GONE;
	const whole = chat.merged ? chat : chat.mergedInto === "" ? undefined : await ifThere(chat.mergedInto);
	const outer = whole ?? chat;
	const members =
		whole === undefined
			? [chat]
			: await membersOf(whole, new Set(known.places.keys()), chat.merged ? [] : [chat], signal);
	const talk = await newestOf(members, known, signal);
	if (talk === undefined) return GONE;
	if (outer.muted || outer.archived || talk.chat.muted || talk.chat.archived)
		return { kind: "gone", messages: talk.messages };
	if (talk.messages.at(-1)!.mine || talk.answered) return { kind: "answered", messages: talk.messages };
	return {
		kind: "waiting",
		conversation: conversationOf(talk, known.places.get(talk.chat.account)!),
		draft: talk.chat.draft,
	};
}

/** The chat once a draft shows in it, or after ten seconds without one: Beeper writes it a moment after it answered. */
async function written(id: string, signal: AbortSignal): Promise<Chat> {
	const until = Date.now() + SHOWS_MS;
	for (let pause = 100; ; pause = Math.min(pause * 2, 500)) {
		const chat = await chatAt(id, signal);
		if (chat.draft !== "" || Date.now() >= until) return chat;
		await sleep(pause, undefined, { signal }).catch(() => signal.throwIfAborted());
	}
}

/** Puts `text` in the chat's draft field, unless other words are there. The other person gets nothing. */
export async function saveDraft(conversation: Conversation, text: string, signal: AbortSignal): Promise<Saved> {
	if (plainWords(text) === "") throw new PlaceError("failed", "There is nothing to save");
	const known = await accounts(signal);
	if ((await placeOf(conversation, known)) === undefined)
		throw new PlaceError("failed", "That account is not to be used");
	const there = await chatAt(conversation.key, signal);
	if (!known.places.has(there.account)) throw new PlaceError("failed", "That account is not to be used");
	const saved: Saved = { kind: "saved", draft: "" };
	if (there.draft !== "") return sameWords(there.draft, text) ? saved : { kind: "occupied" };
	try {
		await beeperRequest("PATCH", chatPath(conversation.key), signal, { body: { draft: { text } } });
	} catch (error) {
		signal.throwIfAborted();
		// It may have been written all the same, or someone's draft appeared meanwhile.
		const now =
			error instanceof NotThere ? undefined : await written(conversation.key, signal).catch(() => undefined);
		signal.throwIfAborted();
		if (now !== undefined && now.draft !== "") return sameWords(now.draft, text) ? saved : { kind: "occupied" };
		if (error instanceof Conflict && error.draft) return { kind: "occupied" };
		throw error;
	}
	const after = await written(conversation.key, signal);
	if (after.draft === "") throw new PlaceError("failed", "Beeper did not keep the draft");
	if (sameWords(after.draft, text)) return saved;
	return { kind: "wrong", why: "The draft in Beeper has other words than what you approved", link: "" };
}

/** Shows the chat in Beeper on the laptop, at his press. Nothing is typed or attached. */
export async function open(address: Address, signal: AbortSignal): Promise<void> {
	const known = await accounts(signal);
	if ((await placeOf(address, known)) === undefined) throw new PlaceError("failed", "That account is not to be used");
	const answer = await beeperRequest("POST", "/v1/focus", signal, { body: { chatID: address.key } });
	if (!isRecord(answer) || answer.success !== true) throw new PlaceError("failed", "Beeper did not open the chat");
}
