// A Beeper Desktop that is only a state file: the parts of its API the plugin may use, behaving like the real one
// (drafts come back as rich text, a second draft is a conflict, a wrong key is 401). Anything else, sending among it,
// is refused and recorded. Reading never changes what is unread.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { changeState, type FakeCall, type FakeChat, type FakeState, readState } from "./state.ts";

export type FakeBeeper = { readonly url: string; readonly close: () => Promise<void> };

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown to rich text, as far as a draft needs it. */
export function richText(text: string): string {
	return text
		.split(/\n{2,}/)
		.map((block) => {
			const lines = escaped(block)
				.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
				.split("\n");
			if (lines.every((line) => line.startsWith("- ")))
				return `<ul>${lines.map((line) => `<li>${line.slice(2)}</li>`).join("")}</ul>`;
			return `<p>${lines.join("<br>")}</p>`;
		})
		.join("");
}

const newestFirst = (chat: FakeChat) => [...chat.messages].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));

function shown(state: FakeState, chat: FakeChat, preview: boolean, participants = 100): Record<string, unknown> {
	const { messages: _, participants: people = [], draftShowsAt, draft, ...rest } = chat;
	const members = state.beeper.chats.filter((one) => chat.merge?.chatIDs.includes(one.id));
	const own = chat.merge === undefined ? chat.messages : members.flatMap((one) => one.messages);
	const last = newestFirst({ ...chat, messages: own })[0];
	const given = participants < 0 ? people : people.slice(0, participants);
	return {
		...rest,
		// A merged chat counts what its members hold.
		...(chat.merge === undefined ? {} : { unreadCount: members.reduce((sum, one) => sum + one.unreadCount, 0) }),
		draft: draftShowsAt !== undefined && Date.now() < draftShowsAt ? null : draft,
		participants: { items: given, hasMore: given.length < people.length, total: people.length },
		lastActivity: last?.timestamp ?? "1970-01-01T00:00:00.000Z",
		...(preview && last !== undefined ? { preview: { ...last, chatID: chat.id, accountID: chat.accountID } } : {}),
	};
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	const text = Buffer.concat(chunks).toString();
	if (text === "") return undefined;
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const keys = (value: unknown): string => (isRecord(value) ? Object.keys(value).sort().join(",") : "");

async function answer(file: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
	const url = new URL(request.url ?? "/", "http://fake");
	const method = request.method ?? "GET";
	const body = await bodyOf(request);
	const call: FakeCall = {
		program: "beeper",
		what: `${method} ${url.pathname}`,
		args: [...url.searchParams].map(([name, value]) => `${name}=${value}`),
		...(body === undefined ? {} : { body }),
	};
	const state = changeState(file, (now) => {
		now.calls.push(call);
		return now;
	});
	const { switches } = state;
	const send = (status: number, value: unknown): void => {
		response.writeHead(status, { "content-type": "application/json", connection: "close" });
		response.end(JSON.stringify(value));
	};
	const refuse = (status = 404): void => {
		changeState(file, (now) => now.refused.push(call));
		send(status, { code: "REFUSED", message: "The fake does not do this" });
	};
	if (switches.beeperClosed || (switches.stopAfterSaves !== undefined && state.saves >= switches.stopAfterSaves)) {
		request.socket.destroy();
		return;
	}
	if (request.headers.authorization !== `Bearer ${state.beeper.token}`) {
		send(401, { code: "UNAUTHORIZED", message: "Invalid token" });
		return;
	}
	if (switches.slowMs) await sleep(switches.slowMs);

	const match = /^\/v1\/chats\/([^/]+)(\/messages)?$/.exec(url.pathname);
	const chat = match === null ? undefined : state.beeper.chats.find((one) => one.id === decodeURIComponent(match[1]!));
	const page = <Item>(items: readonly Item[], fallback: number): Record<string, unknown> => {
		const limit = Number(url.searchParams.get("limit") ?? fallback);
		const from = Number(url.searchParams.get("cursor") ?? 0);
		const hasMore = from + limit < items.length;
		return {
			items: items.slice(from, from + limit),
			hasMore,
			oldestCursor: String(from + limit),
			newestCursor: String(from),
		};
	};

	if (method === "GET" && url.pathname === "/v1/accounts") {
		send(200, switches.beeperShape ? { accounts: state.beeper.accounts } : state.beeper.accounts);
	} else if (method === "GET" && url.pathname === "/v1/chats") {
		const ids = url.searchParams.getAll("accountIDs");
		const of = (one: FakeChat): boolean => ids.length === 0 || ids.includes(one.accountID);
		const items = state.beeper.chats
			// As the real one: a merged chat stands for its members, and matches when one of them does.
			.filter((one) => switches.listMembers || one.mergedIntoChatID === undefined)
			.filter((one) =>
				one.merge === undefined
					? of(one)
					: state.beeper.chats.some((member) => one.merge?.chatIDs.includes(member.id) && of(member)),
			)
			.map((one) => shown(state, one, true, 20))
			.sort((a, b) => (String(a.lastActivity) < String(b.lastActivity) ? 1 : -1));
		send(200, switches.beeperShape ? { chats: items } : page(items, 25));
	} else if (
		(match !== null && chat === undefined && method !== "POST") ||
		switches.vanishes?.includes(chat?.id ?? "")
	) {
		send(404, { code: "NOT_FOUND", message: "Chat not found" });
	} else if (chat !== undefined && switches.unreadable?.includes(chat.id)) {
		send(500, { code: "INTERNAL", message: "Something broke" });
	} else if (chat !== undefined && method === "GET" && match?.[2] === "/messages") {
		const items = newestFirst(chat).map((one) => ({
			senderID: "someone",
			...one,
			chatID: chat.id,
			accountID: chat.accountID,
		}));
		send(200, switches.beeperShape ? { messages: items } : page(items, 20));
	} else if (chat !== undefined && method === "GET") {
		const one = shown(state, chat, false, Number(url.searchParams.get("maxParticipantCount") ?? 100));
		send(200, switches.beeperShape ? { chat: one } : one);
	} else if (chat !== undefined && method === "PATCH" && match?.[2] === undefined) {
		const draft = isRecord(body) ? body.draft : undefined;
		if (keys(body) !== "draft" || keys(draft) !== "text" || !isRecord(draft) || typeof draft.text !== "string") {
			refuse(400);
			return;
		}
		const text = draft.text;
		const saved = changeState(file, (now) => {
			const target = now.beeper.chats.find((one) => one.id === chat.id)!;
			if (now.switches.raceDraft) target.draft ??= { text: richText(now.switches.raceDraft) };
			if (target.draft !== null) return undefined;
			target.draft = { text: richText(now.switches.mangle ? `Not yours. ${text}` : text) };
			// Written a moment after the answer.
			target.draftShowsAt = Date.now() + (now.switches.draftDelayMs ?? 300);
			now.saves++;
			return shown(now, target, false);
		});
		if (saved === undefined)
			send(409, { code: "CONFLICT", message: "A draft already exists. Clear the draft before setting a new one." });
		else if (switches.saveThen === "fail") send(500, { code: "TIMEOUT", message: "Timed out" });
		else if (switches.saveThen === "hang") await sleep(30_000, undefined, { ref: false });
		else send(200, saved);
	} else if (method === "POST" && url.pathname === "/v1/focus") {
		if (keys(body) !== "chatID") {
			refuse(400);
			return;
		}
		changeState(file, (now) => {
			now.beeper.focused = String((body as Record<string, unknown>).chatID);
		});
		send(200, { success: true });
	} else refuse();
}

/** Serves the state file as Beeper, on `port` or a free one. */
export function startFakeBeeper(file: string, port = 0): Promise<FakeBeeper> {
	readState(file);
	const server = createServer((request, response) => {
		answer(file, request, response).catch(() => request.socket.destroy());
	});
	return new Promise((resolve, reject) => {
		server.on("error", reject);
		server.listen(port, "127.0.0.1", () => {
			resolve({
				url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
				close: () =>
					new Promise((done) => {
						server.closeAllConnections();
						server.close(() => done());
					}),
			});
		});
	});
}
