// The places, against fakes only: a fake Beeper on this machine and fake `composio` and `fnox` programs, sharing one
// state file of made-up people. Nothing here can reach his accounts: the environment names fakes from the first line on.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { FAKES, timeZone } from "../env.ts";
import * as beeper from "../places/beeper.ts";
import { COMPOSIO_ACTIONS, type ComposioAction, callComposio } from "../places/composio.ts";
import * as gmail from "../places/gmail.ts";
import { RunError, run } from "../places/run.ts";
import { addTask, type NewTask } from "../places/todoist.ts";
import { type Conversation, type Found, type Mailbox, PLACES, PlaceError, type PlaceId } from "../places/types.ts";
import { type FakeBeeper, startFakeBeeper } from "./fakes/beeper.ts";
import {
	ACCOUNT_IDS,
	changeState,
	chat,
	chatMessage,
	type FakeState,
	mail,
	readState,
	startingState,
	writeState,
} from "./fakes/state.ts";

const program = (name: string): string => fileURLToPath(new URL(`./fakes/${name}`, import.meta.url));

// Never the real things, also when a test forgets to set up.
process.env[FAKES.beeper] = "http://127.0.0.1:9";
process.env[FAKES.composio] = program("composio.mjs");
process.env[FAKES.fnox] = program("fnox.mjs");
delete process.env.NEEDS_YOU_FAKE_STATE;

type World = {
	readonly state: () => FakeState;
	readonly change: (change: (state: FakeState) => void) => void;
	readonly server: FakeBeeper;
};

async function world(t: TestContext, prepare?: (state: FakeState) => void): Promise<World> {
	const folder = mkdtempSync(join(tmpdir(), "needs-you-"));
	const file = join(folder, "state.json");
	const state = startingState();
	prepare?.(state);
	writeState(file, state);
	const server = await startFakeBeeper(file);
	process.env[FAKES.beeper] = server.url;
	process.env.NEEDS_YOU_FAKE_STATE = file;
	t.after(async () => {
		await server.close();
		for (const path of readState(file).files) rmSync(dirname(path), { recursive: true, force: true });
		rmSync(folder, { recursive: true, force: true });
	});
	return { state: () => readState(file), change: (change) => changeState(file, change), server };
}

const signal = new AbortController().signal;
const ALL: ReadonlySet<PlaceId> = new Set(PLACES);
const NONE: ReadonlyMap<string, string> = new Map();
const keys = (found: Found): string[] => found.conversations.map((one) => one.key);
const calls = (w: World, what: string) => w.state().calls.filter((call) => call.what === what);
const patches = (w: World) => w.state().calls.filter((call) => call.what.startsWith("PATCH "));
const trouble = (kind: PlaceError["kind"], message?: RegExp) => (error: unknown) => {
	assert.ok(error instanceof PlaceError, String(error));
	assert.equal(error.kind, kind, error.message);
	if (message) assert.match(error.message, message);
	return true;
};

const unread = (w: World) => {
	const state = w.state();
	return {
		chats: state.beeper.chats.map((one) => [one.id, one.unreadCount, one.isMarkedUnread]),
		mails: Object.values(state.gmail.mails).flatMap((list) =>
			list.filter((one) => !one.labelIds.includes("DRAFT")).map((one) => [one.messageId, one.labelIds]),
		),
	};
};

async function one(found: Promise<Found>, key: string): Promise<Conversation> {
	const conversation = (await found).conversations.find((c) => c.key === key);
	assert.ok(conversation, `${key} was not found`);
	return conversation;
}
const waitingChat = (key: string) => one(beeper.check(ALL, NONE, signal), key);
const waitingMail = (mailbox: Mailbox, key: string) => one(gmail.check(mailbox, NONE, signal), key);
const NADIA = "19a0000000000001";

// Running programs

test("a program runs by its full path, with a time limit, a cap, the signal, and no output in errors", async () => {
	const node = process.execPath;
	const options = { signal, timeoutMs: 20_000 };
	const ran = await run(node, ["-e", "process.stdin.pipe(process.stdout); process.exitCode = 3"], {
		...options,
		input: "over the input",
	});
	assert.deepEqual(ran, { code: 3, stdout: "over the input", stderr: "" });
	const literal = await run(node, ["-e", "process.stdout.write(process.argv[1])", "$(id); `id` | x"], options);
	assert.equal(literal.stdout, "$(id); `id` | x");

	await assert.rejects(run("node", ["-v"], options), /full path/);
	await assert.rejects(run("/nonexistent/program", [], options), /could not be started/);
	const secret = "process.stdout.write('SECRET'); process.stderr.write('SECRET');";
	const started = Date.now();
	const late = (error: unknown) =>
		error instanceof RunError && error.reason === "timeout" && !/SECRET/.test(error.message);
	await assert.rejects(run(node, ["-e", `${secret} setInterval(() => {}, 1000)`], { signal, timeoutMs: 300 }), late);
	assert.ok(Date.now() - started < 10_000);
	await assert.rejects(
		run(node, ["-e", `${secret} process.stdout.write('x'.repeat(100000))`], { ...options, maxBytes: 1000 }),
		(error: unknown) => error instanceof RunError && error.reason === "too-much" && !/SECRET/.test(error.message),
	);
	const controller = new AbortController();
	setTimeout(() => controller.abort(new Error("stopped")), 200);
	await assert.rejects(
		run(node, ["-e", "setInterval(() => {}, 1000)"], { signal: controller.signal, timeoutMs: 20_000 }),
		/stopped/,
	);
});

test("the child is really killed on time-out, also what it started", async () => {
	const file = join(tmpdir(), `needs-you-alive-${process.pid}`);
	const script = `require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => require('node:fs').writeFileSync(process.argv[1], 'x'), 1500)", ${JSON.stringify(file)}], { stdio: "inherit" }); setInterval(() => {}, 1000)`;
	await assert.rejects(run(process.execPath, ["-e", script], { signal, timeoutMs: 700 }), /too long/);
	await new Promise((resolve) => setTimeout(resolve, 2000));
	assert.equal(existsSync(file), false);
});

// The doors

test("Beeper: everything but the allowed requests is refused before anything leaves", async (t) => {
	const w = await world(t);
	const no = async (method: string, path: string, body?: unknown): Promise<void> => {
		await assert.rejects(
			beeper.beeperRequest(method as "GET", path, signal, body === undefined ? {} : { body }),
			trouble("failed", /may do/),
			`${method} ${path} ${JSON.stringify(body)}`,
		);
	};
	const chatPath = "/v1/chats/!mara%3Ademo";
	await no("POST", `${chatPath}/messages`, { text: "hi" });
	await no("POST", `${chatPath}/read`);
	await no("POST", `${chatPath}/unread`);
	await no("POST", `${chatPath}/archive`, { archived: true });
	await no("POST", `${chatPath}/messages/1/reactions`, { reactionKey: "+" });
	await no("DELETE", `${chatPath}/messages/1`);
	await no("PUT", `${chatPath}/messages/1`, { text: "x" });
	await no("POST", "/v1/chats", {});
	await no("POST", "/v1/chats/start", {});
	await no("GET", "/v1/chats/search");
	await no("GET", "/v1/chats/..");
	await no("GET", "/v1/chats/%2e%2e/messages");
	await no("GET", "/v1/info");
	await no("GET", `${chatPath}?x=1`);
	await no("PATCH", chatPath, { isArchived: true });
	await no("PATCH", chatPath, { isMuted: true });
	await no("PATCH", chatPath, { draft: null });
	await no("PATCH", chatPath, { draft: { text: "" } });
	await no("PATCH", chatPath, { draft: { text: "x" }, isArchived: true });
	await no("PATCH", chatPath, { draft: { text: "x", attachments: {} } });
	await no("PATCH", `${chatPath}/messages`, { draft: { text: "x" } });
	await no("POST", "/v1/focus", { chatID: "!mara:demo", draftText: "x" });
	await no("POST", "/v1/focus", { chatID: "!mara:demo", draftAttachmentPath: "/etc/passwd" });
	await no("POST", "/v1/focus", {});
	await no("PATCH", "/v1/accounts", { draft: { text: "x" } });
	assert.deepEqual(w.state().calls, []);
});

test("composio: any other action or account form is refused before a program starts", async (t) => {
	const w = await world(t);
	for (const action of [
		"GMAIL_SEND_EMAIL",
		"GMAIL_REPLY_TO_THREAD",
		"GMAIL_ADD_LABEL_TO_EMAIL",
		"TODOIST_DELETE_TASK",
		"TYPEFULLY_DELETE_DRAFT",
		"SLACK_SEND_MESSAGE",
	])
		await assert.rejects(
			callComposio(action as ComposioAction, "contact@example.com", {}, signal),
			trouble("failed", /may do/),
		);
	await assert.rejects(callComposio("GMAIL_LIST_DRAFTS", "--help", {}, signal), trouble("failed"));
	assert.deepEqual(w.state().calls, []);
	assert.equal(COMPOSIO_ACTIONS.length, 13);
});

// Beeper

test("Beeper: who waits, in his order, and who is left out", async (t) => {
	const w = await world(t);
	const before = unread(w);
	const found = await beeper.check(ALL, NONE, signal);
	// WhatsApp and LinkedIn first (longest waiting first), then other 1:1, then the mention.
	assert.deepEqual(keys(found), ["!jonas:demo", "!mara:demo", "!sam:demo", "!company:demo", "!team:demo"]);
	assert.equal(found.left, 0);
	assert.deepEqual(found.skipped, ["glow_salon_demo"]);
	const mara = found.conversations[1]!;
	assert.equal(mara.place, "whatsapp");
	assert.equal(mara.account, ACCOUNT_IDS.whatsapp);
	assert.equal(mara.who, "Mara Lind");
	assert.equal(mara.version, "m3");
	assert.deepEqual(
		mara.messages.map((m) => [m.mine, m.who, m.text]),
		[
			[true, "You", "Hi Mara!"],
			[false, "Mara Lind", "Are we still on for Thursday?"],
			[false, "Mara Lind", "[picture]"],
		],
	);
	assert.deepEqual([mara.subject, mara.link, mara.to, mara.cc, mara.bulk], ["", "", [], [], false]);
	// The other Instagram account: no request names it or its chat.
	const asked = w.state().calls.filter((call) => call.program === "beeper");
	assert.ok(!JSON.stringify(asked).includes("instagram_other"));
	assert.ok(!JSON.stringify(asked).includes("glow"));
	assert.ok(!JSON.stringify(asked).includes("telegram"));
	assert.ok(!JSON.stringify(found).includes("Secret of the other account"));
	assert.ok(asked.every((call) => call.what.startsWith("GET ")));
	assert.deepEqual(w.state().refused, []);
	assert.deepEqual(unread(w), before);
});

test("Beeper: a place that is off is not read, and known versions come once", async (t) => {
	const w = await world(t);
	const whatsapp = await beeper.check(new Set<PlaceId>(["whatsapp", "contact@example.com"]), NONE, signal);
	assert.deepEqual(keys(whatsapp), ["!mara:demo"]);
	assert.ok(!w.state().calls.some((call) => call.what.includes("jonas")));
	const known = new Map([["!mara:demo", "m3"]]);
	assert.deepEqual(keys(await beeper.check(new Set<PlaceId>(["whatsapp"]), known, signal)), []);
	w.change((state) => {
		state.beeper.chats[0]!.messages.push(chatMessage(Date.now(), "m4", 0, "Mara Lind", "Hello?"));
	});
	assert.deepEqual(keys(await beeper.check(new Set<PlaceId>(["whatsapp"]), known, signal)), ["!mara:demo"]);
});

test("Beeper: 60 unread over several checks come exactly once each, past one page of chats", async (t) => {
	const now = Date.now();
	await world(t, (state) => {
		state.beeper.chats = Array.from({ length: 60 }, (_, n) =>
			chat(`!c${n}:demo`, ACCOUNT_IDS.whatsapp, "WhatsApp", `Person ${n}`, [
				chatMessage(now, `v${n}`, 1 + n, `Person ${n}`, "hi"),
			]),
		);
		// Read chats that push some of the unread ones to a second page.
		for (let n = 0; n < 80; n++)
			state.beeper.chats.push(
				chat(
					`!read${n}:demo`,
					ACCOUNT_IDS.whatsapp,
					"WhatsApp",
					`Read ${n}`,
					[chatMessage(now, `r${n}`, 0.5, "x", "x")],
					{
						unreadCount: 0,
					},
				),
			);
	});
	const known = new Map<string, string>();
	const seen: string[] = [];
	const left: number[] = [];
	for (let round = 0; round < 6; round++) {
		const found = await beeper.check(ALL, known, signal);
		assert.ok(found.conversations.length <= 12);
		left.push(found.left);
		for (const c of found.conversations) {
			seen.push(c.key);
			known.set(c.key, c.version);
		}
	}
	assert.deepEqual(left, [48, 36, 24, 12, 0, 0]);
	assert.equal(seen.length, 60);
	assert.equal(new Set(seen).size, 60);
	// The newest twelve first, the longest waiting of them on top.
	assert.deepEqual(
		seen.slice(0, 12),
		Array.from({ length: 12 }, (_, n) => `!c${11 - n}:demo`),
	);
	assert.equal(seen.at(-12), "!c59:demo");
});

const merged = (state: FakeState): void => {
	const now = Date.now();
	const member = { mergedIntoChatID: "!nils:merged" };
	state.beeper.chats.push(
		chat("!nils:merged", ACCOUNT_IDS.whatsapp, "WhatsApp", "Nils", [], {
			merge: { chatIDs: ["!nils:wa", "!nils:li", "!nils:glow"] },
		}),
		chat(
			"!nils:wa",
			ACCOUNT_IDS.whatsapp,
			"WhatsApp",
			"Nils",
			[chatMessage(now, "w1", 6, "Nils", "On WhatsApp")],
			member,
		),
		chat(
			"!nils:li",
			ACCOUNT_IDS.linkedin,
			"LinkedIn",
			"Nils",
			[chatMessage(now, "l1", 2, "Nils", "On LinkedIn")],
			member,
		),
		chat(
			"!nils:glow",
			ACCOUNT_IDS.otherInstagram,
			"Instagram",
			"Nils",
			[chatMessage(now, "g9", 1, "Nils", "Other account")],
			member,
		),
	);
};

test("Beeper: merged chats show once, as the member with the newest message", async (t) => {
	const w = await world(t, merged);
	const check = async () => (await beeper.check(ALL, NONE, signal)).conversations.filter((c) => c.who === "Nils");
	const nils = await check();
	assert.equal(nils.length, 1);
	assert.deepEqual([nils[0]!.key, nils[0]!.place, nils[0]!.version], ["!nils:li", "linkedin", "l1"]);
	// The list gave the merged chat alone: the members were asked for, without their participants.
	const asked = w.state().calls.filter((call) => call.what.includes("nils"));
	assert.deepEqual(
		asked.filter((call) => !call.what.endsWith("/messages")).map((call) => [call.what, call.args]),
		["wa", "li", "glow"].map((id) => [`GET /v1/chats/!nils%3A${id}`, ["maxParticipantCount=0"]]),
	);
	// The member of the other Instagram account is never read.
	assert.ok(!asked.some((call) => /nils%3A(glow|merged)\/messages/.test(call.what)));

	// Read again at the older member: the newest one answers.
	const again = await beeper.read({ place: "whatsapp", account: ACCOUNT_IDS.whatsapp, key: "!nils:wa" }, signal);
	assert.equal(again.kind === "waiting" && again.conversation.key, "!nils:li");

	assert.deepEqual(await beeper.saveDraft(nils[0]!, "Hi Nils", signal), { kind: "saved", draft: "" });
	assert.deepEqual(
		patches(w).map((call) => call.what),
		["PATCH /v1/chats/!nils%3Ali"],
	);

	// A list that does give the members: the same answer, and each asked once at most.
	w.change((s) => {
		s.switches.listMembers = true;
		s.calls = [];
	});
	assert.deepEqual(
		(await check()).map((c) => c.key),
		["!nils:li"],
	);
	assert.deepEqual(
		w.state().calls.filter((call) => /nils%3A(wa|li)$/.test(call.what)),
		[],
	);

	// He answers in the other member: the person is answered.
	w.change((state) => {
		state.switches = {};
		state.beeper.chats
			.find((c) => c.id === "!nils:wa")!
			.messages.push(chatMessage(Date.now(), "w2", 0, "Sam Demo", "Done", { isSender: true }));
	});
	assert.deepEqual(await check(), []);
	assert.equal((await beeper.read(nils[0]!, signal)).kind, "answered");
});

test("Beeper: a muted or archived chat is gone, also a person's merged or newest chat", async (t) => {
	const w = await world(t, merged);
	const mara = await waitingChat("!mara:demo");
	const nils = await waitingChat("!nils:li");
	const set = (id: string, flags: { isMuted?: boolean; isArchived?: boolean }) =>
		w.change((s) => {
			Object.assign(s.beeper.chats.find((c) => c.id === id)!, { isMuted: false, isArchived: false, ...flags });
		});
	const reads = async (conversation: Conversation) => (await beeper.read(conversation, signal)).kind;
	for (const flags of [{ isMuted: true }, { isArchived: true }]) {
		set("!mara:demo", flags);
		assert.equal(await reads(mara), "gone");
		set("!nils:merged", flags);
		assert.equal(await reads(nils), "gone");
		set("!nils:merged", {});
		assert.equal(await reads(nils), "waiting");
		set("!nils:li", flags);
		assert.equal(await reads(nils), "gone");
		set("!nils:li", {});
	}
	set("!nils:merged", { isMuted: true });
	assert.ok(!(await beeper.check(ALL, NONE, signal)).conversations.some((c) => c.who === "Nils"));
});

test("Beeper: a group waits for a mention, named by its newest mentioning message and shown with it", async (t) => {
	const now = Date.now();
	const group = (
		id: string,
		messages: ReturnType<typeof chatMessage>[],
		more: Partial<FakeState["beeper"]["chats"][0]> = {},
	) => chat(id, ACCOUNT_IDS.slack, "Slack", id, messages, { type: "group", unreadMentionsCount: 1, ...more });
	const later = (count: number) =>
		Array.from({ length: count }, (_, n) => chatMessage(now, `later${n}`, (count - n) / 100, "Ines", `chatter ${n}`));
	// Thirty people before him: the list's twenty leave him out.
	const crowd = [
		...Array.from({ length: 30 }, (_, n) => ({ id: `@u${n}:demo`, isSelf: false })),
		{ id: "@slack-me:demo", isSelf: true },
	];
	const w = await world(t, (state) => {
		state.beeper.chats = [
			group("!account:demo", [
				chatMessage(now, "a1", 5, "Ines", "old", { mentions: ["@sam:demo"] }),
				chatMessage(now, "a2", 4, "Ines", "new", { mentions: ["@sam:demo"] }),
				chatMessage(now, "a3", 3, "Ines", "not him", { mentions: ["@ines:demo"] }),
			]),
			group("!room:demo", [chatMessage(now, "r1", 2, "Ines", "all of you", { mentions: ["@room"] })]),
			group("!crowd:demo", [chatMessage(now, "c1", 2, "Ines", "you?", { mentions: ["@slack-me:demo"] })], {
				participants: crowd,
			}),
			group("!far:demo", [chatMessage(now, "f1", 9, "Ines", "question", { mentions: ["@room"] }), ...later(20)]),
			group("!old:demo", [chatMessage(now, "o1", 2, "Ines", "@Sam are you in?", { mentions: null })]),
			group("!none:demo", [chatMessage(now, "n1", 2, "Ines", "hello all", { mentions: [] })]),
			chat("!one:demo", ACCOUNT_IDS.slack, "Slack", "One", [
				chatMessage(now, "s1", 1, "Ines", "hi", { mentions: ["@sam:demo"] }),
			]),
		];
	});
	const found = await beeper.check(ALL, NONE, signal);
	assert.deepEqual(Object.fromEntries(found.conversations.map((c) => [c.key, c.mention])), {
		"!one:demo": "",
		"!far:demo": "f1",
		"!account:demo": "a2",
		"!room:demo": "r1",
		"!crowd:demo": "c1",
		"!old:demo": "o1",
		// Beeper counts a mention none of these messages shows: its word stands.
		"!none:demo": "n1",
	});
	assert.equal(found.left, 0);
	const far = found.conversations.find((c) => c.key === "!far:demo")!;
	assert.equal(far.version, "later19");
	// The mention stays among the eight, with the newest seven.
	assert.deepEqual(
		far.messages.map((m) => m.id),
		["f1", ...Array.from({ length: 7 }, (_, n) => `later${n + 13}`)],
	);
	const mentionOf = async (conversation: Conversation) => {
		const reading = await beeper.read(conversation, signal);
		return reading.kind === "waiting" ? reading.conversation.mention : reading.kind;
	};
	assert.equal(await mentionOf(far), "f1");
	assert.equal(await mentionOf(found.conversations.find((c) => c.key === "!account:demo")!), "a2");
	assert.equal(await mentionOf(found.conversations.find((c) => c.key === "!crowd:demo")!), "c1");
	assert.deepEqual(w.state().refused, []);
});

test("Beeper: a mention that can't be told stands from the oldest unread message on, never dropped", async (t) => {
	const now = Date.now();
	const said = (id: string, hours: number, more: Parameters<typeof chatMessage>[5] = {}) =>
		chatMessage(now, id, hours, "Ines", id, { mentions: ["@who-is-that:demo"], ...more });
	const group = (id: string, messages: ReturnType<typeof chatMessage>[], more = {}) =>
		chat(id, ACCOUNT_IDS.slack, "Slack", id, messages, { type: "group", unreadMentionsCount: 1, ...more });
	const w = await world(t, (state) => {
		state.beeper.chats = [
			group("!flag:demo", [
				said("f1", 30, { isUnread: false }),
				said("f2", 20, { isUnread: true }),
				...Array.from({ length: 12 }, (_, n) => said(`f-later${n}`, 10 - n / 2, { isUnread: true })),
			]),
			group("!key:demo", [said("k1", 5), said("k2", 4), said("k3", 3)], {
				lastReadMessageSortKey: String(now - 4.5 * 3_600_000),
			}),
			group("!bare:demo", [said("b1", 5), said("b2", 4)]),
			// An old mention he read and answered is not the one Beeper counts.
			group("!old:demo", [
				said("o1", 9, { isUnread: false, mentions: ["@room"] }),
				said("o2", 8, { isSender: true }),
				said("o3", 2, { isUnread: true }),
			]),
		];
	});
	const found = await beeper.check(ALL, NONE, signal);
	const of = (key: string) => found.conversations.find((c) => c.key === key)!;
	assert.deepEqual(Object.fromEntries(found.conversations.map((c) => [c.key, c.mention])), {
		"!flag:demo": "f2",
		"!old:demo": "o3",
		"!key:demo": "k2",
		"!bare:demo": "b2",
	});
	assert.deepEqual(
		of("!flag:demo").messages.map((m) => m.id),
		["f2", "f-later5", "f-later6", "f-later7", "f-later8", "f-later9", "f-later10", "f-later11"],
	);
	for (const conversation of found.conversations) {
		const reading = await beeper.read(conversation, signal);
		assert.equal(reading.kind === "waiting" && reading.conversation.mention, conversation.mention, conversation.key);
	}
	assert.deepEqual(w.state().refused, []);
});

test("Beeper: a message of his own after the mention means answered", async (t) => {
	const now = Date.now();
	const mention = { mentions: ["@sam:demo"] };
	const chatter = (from: number, count: number) =>
		Array.from({ length: count }, (_, n) => chatMessage(now, `c${from}-${n}`, from - n / 100, "Ines", "chatter"));
	const w = await world(t, (state) => {
		const group = (id: string, messages: ReturnType<typeof chatMessage>[]) =>
			chat(id, ACCOUNT_IDS.slack, "Slack", id, messages, { type: "group", unreadMentionsCount: 1 });
		const mine = (id: string, hours: number) => chatMessage(now, id, hours, "Sam", "done", { isSender: true });
		state.beeper.chats = [
			group("!near:demo", [chatMessage(now, "n1", 5, "Ines", "you?", mention), mine("n2", 4), ...chatter(3, 2)]),
			// His answer and the mention are further back than the newest eight.
			group("!far:demo", [chatMessage(now, "f1", 9, "Ines", "you?", mention), mine("f2", 8), ...chatter(3, 20)]),
			// Mentioned again after his answer: that one waits.
			group("!again:demo", [
				chatMessage(now, "a1", 9, "Ines", "you?", mention),
				mine("a2", 8),
				chatMessage(now, "a3", 7, "Ines", "and now?", mention),
			]),
		];
	});
	const found = await beeper.check(ALL, NONE, signal);
	assert.deepEqual(keys(found), ["!again:demo"]);
	assert.equal(found.left, 0);
	const reads = async (key: string) =>
		(await beeper.read({ place: "slack", account: ACCOUNT_IDS.slack, key }, signal)).kind;
	assert.equal(await reads("!near:demo"), "answered");
	assert.equal(await reads("!far:demo"), "answered");
	assert.equal(await reads("!again:demo"), "waiting");
	// Read and answered on the phone: Beeper counts no mention any more.
	w.change((s) => {
		for (const one of s.beeper.chats) Object.assign(one, { unreadCount: 0, unreadMentionsCount: 0 });
	});
	assert.equal(await reads("!far:demo"), "answered");
});

test("Beeper: a draft that shows late is waited for, and one that never shows is a failure", async (t) => {
	const w = await world(t, (state) => {
		state.switches.draftDelayMs = 1500;
	});
	const mara = await waitingChat("!mara:demo");
	const jonas = await waitingChat("!jonas:demo");
	const sam = await waitingChat("!sam:demo");
	let started = Date.now();
	assert.deepEqual(await beeper.saveDraft(mara, "See you", signal), { kind: "saved", draft: "" });
	assert.ok(Date.now() - started >= 1500);
	// Also when Beeper's answer said it failed.
	w.change((s) => {
		s.switches = { saveThen: "fail", draftDelayMs: 800 };
	});
	assert.deepEqual(await beeper.saveDraft(jonas, "Sending it", signal), { kind: "saved", draft: "" });
	w.change((s) => {
		s.switches = { draftDelayMs: 3_600_000 };
	});
	started = Date.now();
	await assert.rejects(beeper.saveDraft(sam, "Ask away", AbortSignal.timeout(700)), { name: "TimeoutError" });
	assert.ok(Date.now() - started < 3000);
	const team = await waitingChat("!team:demo");
	started = Date.now();
	await assert.rejects(beeper.saveDraft(team, "On it", signal), trouble("failed", /did not keep/));
	const waited = Date.now() - started;
	assert.ok(waited >= 10_000 && waited < 15_000, String(waited));
});

test("Beeper: deleted messages, reactions and notices don't count", async (t) => {
	const now = Date.now();
	await world(t, (state) => {
		state.beeper.chats = [
			chat("!a:demo", ACCOUNT_IDS.whatsapp, "WhatsApp", "A", [
				chatMessage(now, "a1", 3, "A", "question"),
				chatMessage(now, "a2", 2, "Sam", "answer", { isSender: true }),
				chatMessage(now, "a3", 1, "A", "👍", { type: "REACTION" }),
			]),
			chat("!b:demo", ACCOUNT_IDS.whatsapp, "WhatsApp", "B", [
				chatMessage(now, "b1", 3, "B", "<p>Tom &amp; <strong>Ann</strong><br>ok?</p>"),
				chatMessage(now, "b2", 2, "B", "gone", { isDeleted: true }),
				chatMessage(now, "b3", 1, "B", "joined", { type: "NOTICE" }),
				...Array.from({ length: 9 }, (_, n) => chatMessage(now, `b-r${n}`, 0.5, "B", "+1", { type: "REACTION" })),
			]),
		];
	});
	const found = await beeper.check(ALL, NONE, signal);
	assert.deepEqual(keys(found), ["!b:demo"]);
	assert.equal(found.conversations[0]!.version, "b1");
	assert.equal(found.conversations[0]!.messages[0]!.text, "Tom & Ann\nok?");
});

test("Beeper: closed, a wrong key, a changed answer, slow and an unreadable chat", async (t) => {
	const w = await world(t);
	const check = (s = signal) => beeper.check(ALL, NONE, s);
	const spare = await startFakeBeeper(process.env.NEEDS_YOU_FAKE_STATE!);
	await spare.close();
	process.env[FAKES.beeper] = spare.url;
	await assert.rejects(check(), trouble("closed", /^Beeper is closed$/));
	process.env[FAKES.beeper] = w.server.url;
	w.change((s) => {
		s.switches.beeperClosed = true;
	});
	await assert.rejects(check(), trouble("closed"));

	w.change((s) => {
		s.switches = {};
		s.beeper.token = "another-key";
	});
	await assert.rejects(check(), trouble("sign-in"));
	assert.ok(w.state().calls.some((call) => call.program === "fnox"));
	// The key changed: asked for once more, then it works.
	w.change((s) => {
		s.fnox.token = "another-key";
		s.calls = [];
	});
	assert.equal(keys(await check()).length, 5);
	assert.equal(w.state().calls.filter((call) => call.program === "fnox").length, 1);
	w.change((s) => {
		s.beeper.token = "no-key-any-more";
		s.fnox.token = "";
	});
	await assert.rejects(check(), trouble("sign-in", /fnox/));
	w.change((s) => {
		s.beeper.token = "fake-beeper-key";
		s.fnox.token = "fake-beeper-key";
		s.switches.beeperShape = true;
	});
	await assert.rejects(check(), trouble("failed", /form/));
	w.change((s) => {
		s.switches = { slowMs: 3000 };
	});
	await assert.rejects(check(AbortSignal.timeout(300)), { name: "TimeoutError" });
	w.change((s) => {
		s.switches = { unreadable: ["!mara:demo"] };
	});
	assert.deepEqual(keys(await check()), ["!jonas:demo", "!sam:demo", "!company:demo", "!team:demo"]);
	w.change((s) => {
		s.switches = { unreadable: s.beeper.chats.map((c) => c.id) };
	});
	await assert.rejects(check(), trouble("failed", /500/));
	assert.deepEqual(w.state().refused, []);
});

test("Beeper: a chat read again", async (t) => {
	const w = await world(t);
	const mara = await waitingChat("!mara:demo");
	const reading = await beeper.read(mara, signal);
	assert.deepEqual(reading, { kind: "waiting", conversation: mara, draft: "" });
	assert.equal(
		(await beeper.read({ place: "whatsapp", account: ACCOUNT_IDS.whatsapp, key: "!done:demo" }, signal)).kind,
		"answered",
	);
	assert.equal(
		(await beeper.read({ place: "whatsapp", account: ACCOUNT_IDS.whatsapp, key: "!nobody:demo" }, signal)).kind,
		"gone",
	);
	w.change((s) => {
		s.calls = [];
	});
	const other = { place: "instagram", account: ACCOUNT_IDS.otherInstagram, key: "!glow:demo" } as const;
	assert.equal((await beeper.read(other, signal)).kind, "gone");
	await assert.rejects(beeper.open(other, signal), trouble("failed"));
	// Also when it is named under an allowed account.
	const lied = { ...other, account: ACCOUNT_IDS.instagram };
	assert.equal((await beeper.read(lied, signal)).kind, "gone");
	assert.ok(!w.state().calls.some((call) => call.what.includes("glow%3Ademo/messages")));
	await assert.rejects(
		beeper.read({ place: "x", account: "vanished", key: "!sam:demo" }, signal),
		trouble("failed", /isn't in Beeper/),
	);
});

test("Beeper: a draft is saved once, never over other words, and nothing else changes", async (t) => {
	const w = await world(t);
	const before = unread(w);
	const mara = await waitingChat("!mara:demo");
	const text = "Yes, **Thursday** works & <3\n\n- at 10\n- at my place";
	assert.deepEqual(await beeper.saveDraft(mara, text, signal), { kind: "saved", draft: "" });
	assert.match(w.state().beeper.chats[0]!.draft!.text, /<strong>Thursday<\/strong>/);
	const reading = await beeper.read(mara, signal);
	assert.equal(reading.kind === "waiting" && reading.draft, "Yes, Thursday works & <3\n\n- at 10\n- at my place");
	// Again: our words are there.
	assert.deepEqual(await beeper.saveDraft(mara, text, signal), { kind: "saved", draft: "" });
	assert.deepEqual(await beeper.saveDraft(mara, "Something else", signal), { kind: "occupied" });
	assert.equal(patches(w).length, 1);
	assert.deepEqual(patches(w)[0]!.body, { draft: { text } });
	assert.deepEqual(unread(w), before);
	assert.deepEqual(w.state().refused, []);
	await assert.rejects(beeper.saveDraft(mara, "  ", signal), trouble("failed"));
});

test("Beeper: an unclear save is looked up, never written twice", async (t) => {
	const w = await world(t);
	const mara = await waitingChat("!mara:demo");
	const jonas = await waitingChat("!jonas:demo");
	w.change((s) => {
		s.switches.saveThen = "fail";
	});
	assert.deepEqual(await beeper.saveDraft(mara, "See you", signal), { kind: "saved", draft: "" });
	w.change((s) => {
		s.switches.saveThen = "hang";
	});
	await assert.rejects(beeper.saveDraft(jonas, "Sending it", AbortSignal.timeout(1500)), { name: "TimeoutError" });
	w.change((s) => {
		s.switches = {};
	});
	assert.deepEqual(await beeper.saveDraft(jonas, "Sending it", signal), { kind: "saved", draft: "" });
	assert.equal(patches(w).length, 2);
	assert.equal(w.state().saves, 2);

	// A draft of his appears between looking and writing.
	const team = await waitingChat("!team:demo");
	w.change((s) => {
		s.switches = { raceDraft: "Typing this myself" };
	});
	assert.deepEqual(await beeper.saveDraft(team, "On it", signal), { kind: "occupied" });
	const sam = await waitingChat("!sam:demo");
	w.change((s) => {
		s.switches = { mangle: true };
	});
	const wrong = await beeper.saveDraft(sam, "Ask away", signal);
	assert.equal(wrong.kind, "wrong");
});

test("Beeper closes after two of four drafts: two saved, the next try saves only the others", async (t) => {
	const w = await world(t);
	const four = (await beeper.check(ALL, NONE, signal)).conversations.slice(0, 4);
	w.change((s) => {
		s.switches.stopAfterSaves = 2;
	});
	const results: string[] = [];
	for (const conversation of four)
		results.push(
			await beeper.saveDraft(conversation, "Ok", signal).then(
				(saved) => saved.kind,
				(error: PlaceError) => error.kind,
			),
		);
	// The second save's read back already finds Beeper closed; the next try finds its draft.
	assert.deepEqual(results, ["saved", "closed", "closed", "closed"]);
	w.change((s) => {
		s.switches = {};
	});
	for (const conversation of four) assert.equal((await beeper.saveDraft(conversation, "Ok", signal)).kind, "saved");
	// The second may be asked for again before its draft shows; it is refused then, never written twice.
	assert.equal(w.state().saves, 4);
});

test("Beeper: opening a chat passes only the chat", async (t) => {
	const w = await world(t);
	await beeper.open(await waitingChat("!mara:demo"), signal);
	assert.equal(w.state().beeper.focused, "!mara:demo");
	assert.deepEqual(calls(w, "POST /v1/focus")[0]!.body, { chatID: "!mara:demo" });
});

test("Beeper: an account that isn't connected is named, and the others are still checked", async (t) => {
	const w = await world(t);
	const status = (id: string, value: string) =>
		w.change((s) => {
			s.beeper.accounts.find((a) => a.accountID === id)!.status = value;
		});
	const check = (on = ALL) => beeper.check(on, NONE, signal);
	assert.deepEqual((await check()).trouble, []);
	status(ACCOUNT_IDS.whatsapp, "reconnect_required");
	status(ACCOUNT_IDS.linkedin, "backfilling");
	status(ACCOUNT_IDS.otherInstagram, "disconnected");
	status(ACCOUNT_IDS.telegram, "disconnected");
	const found = await check();
	assert.deepEqual(found.trouble, [
		{ place: "whatsapp", why: "WhatsApp needs to be connected again in Beeper" },
		{ place: "linkedin", why: "LinkedIn is still loading its messages in Beeper" },
	]);
	// What Beeper still holds is read.
	assert.equal(found.conversations.length, 5);
	assert.deepEqual((await check(new Set<PlaceId>(["slack"]))).trouble, []);

	// A second Slack that doesn't work, beside the one that does.
	w.change((s) => {
		s.beeper.accounts.push({
			accountID: "slackgo.T2-U2",
			network: "Slack",
			user: { id: "u2", fullName: "Sam at Side Project" },
			status: "connection_required",
		});
	});
	const slack = await check(new Set<PlaceId>(["slack"]));
	assert.deepEqual(slack.trouble, [
		{ place: "slack", why: "Slack (Sam at Side Project) needs to be connected again in Beeper" },
	]);
	assert.deepEqual(keys(slack), ["!team:demo"]);
});

test("Beeper: a chat deleted during a check is left out, and that is no failure", async (t) => {
	const w = await world(t, (state) => {
		state.switches.vanishes = ["!mara:demo"];
	});
	assert.deepEqual(keys(await beeper.check(ALL, NONE, signal)), [
		"!jonas:demo",
		"!sam:demo",
		"!company:demo",
		"!team:demo",
	]);
	assert.deepEqual(keys(await beeper.check(new Set<PlaceId>(["whatsapp"]), NONE, signal)), []);
	assert.deepEqual(w.state().refused, []);
});

// Gmail

test("Gmail: a conversation over several pages is read to its newest message", async (t) => {
	const now = Date.now();
	const long = (count: number) =>
		Array.from({ length: count }, (_, n) =>
			mail(
				now,
				`long${n}`,
				"long",
				(count - n) / 100,
				"Ann <ann@people.example>",
				"contact@example.com",
				"Long",
				`Part ${n}`,
			),
		);
	const w = await world(t, (state) => {
		state.gmail.mails["contact@example.com"] = long(30);
		state.switches.threadPage = 3;
	});
	const ann = await waitingMail("contact@example.com", "long");
	assert.equal(ann.version, "long29");
	assert.deepEqual(
		ann.messages.map((m) => m.text),
		[22, 23, 24, 25, 26, 27, 28, 29].map((n) => `Part ${n}`),
	);
	const pages = calls(w, "GMAIL_FETCH_MESSAGE_BY_THREAD_ID").map((call) => call.body as Record<string, unknown>);
	assert.equal(pages.length, 10);
	assert.deepEqual(pages.slice(0, 2), [{ thread_id: "long" }, { thread_id: "long", page_token: "3" }]);

	// His answer is on the last page only.
	w.change((s) => {
		s.gmail.mails["contact@example.com"]!.at(-1)!.labelIds = ["SENT"];
	});
	assert.equal((await gmail.read(ann, signal)).kind, "answered");
	// Too long to read whole is a failure, never a judgement on a part of it.
	w.change((s) => {
		s.gmail.mails["contact@example.com"] = long(51);
		s.switches.threadPage = 1;
	});
	await assert.rejects(gmail.read(ann, signal), trouble("failed", /too long/));
});

test("Gmail: a conversation deleted during a check is left out, and that is no failure", async (t) => {
	const w = await world(t, (state) => {
		state.switches.vanishes = [NADIA];
	});
	const found = await gmail.check("contact@example.com", NONE, signal);
	assert.deepEqual(keys(found), ["19a0000000000002", "19a0000000000003", "19a0000000000004"]);
	assert.equal(found.left, 0);
	// Also when it was the only one.
	w.change((s) => {
		s.switches.vanishes = s.gmail.mails["contact@example.com"]!.map((m) => m.threadId);
	});
	assert.deepEqual(await gmail.check("contact@example.com", NONE, signal), {
		conversations: [],
		left: 0,
		handled: [],
	});
	assert.equal(
		(await gmail.read({ place: "contact@example.com", account: "contact@example.com", key: NADIA }, signal)).kind,
		"gone",
	);
});

test("Gmail: only a conversation that isn't there is gone; anything else not found is a failure", async (t) => {
	const w = await world(t);
	const nadia = await waitingMail("contact@example.com", NADIA);
	const says = (switches: FakeState["switches"]) =>
		w.change((s) => {
			s.switches = switches;
		});
	for (const threadError of [
		"404 Client Error: Requested entity was not found.",
		'{"error": {"code": 404, "errors": [{"reason": "notFound"}]}}',
		`404 Client Error: Not Found for url: https://gmail.googleapis.com/gmail/v1/users/me/threads/${NADIA}`,
		"Thread not found",
		"Error for user me: Requested entity was not found.",
	]) {
		says({ threadError });
		assert.equal((await gmail.read(nadia, signal)).kind, "gone", threadError);
	}
	for (const threadError of [
		"Tool GMAIL_FETCH_MESSAGE_BY_THREAD_ID not found",
		"404 Not Found: Tool not found",
		"Toolkit gmail not found",
		"User not found (404)",
		"Resource not found",
		"404",
	]) {
		says({ threadError });
		await assert.rejects(gmail.read(nadia, signal), trouble("failed"), threadError);
		says({ stderr: threadError });
		await assert.rejects(gmail.read(nadia, signal), trouble("failed"), threadError);
	}
	// A very long error costs no time, and only its beginning counts.
	for (const [threadError, kind] of [
		["404 ".repeat(100_000), "failed"],
		[`Requested entity was not found. ${"x".repeat(400_000)}`, "gone"],
		[`${"x".repeat(400_000)} Requested entity was not found.`, "failed"],
	] as const) {
		says({ threadError });
		const started = Date.now();
		if (kind === "gone") assert.equal((await gmail.read(nadia, signal)).kind, "gone");
		else await assert.rejects(gmail.read(nadia, signal), trouble("failed"));
		assert.ok(Date.now() - started < 3000);
	}
	says({ threadError: "Connected account not found" });
	await assert.rejects(gmail.read(nadia, signal), trouble("sign-in"));
	// Nor is it a mailbox or a tool that has gone, whatever is said of it.
	says({ stderr: "404: Requested entity was not found." });
	await assert.rejects(gmail.check("contact@example.com", NONE, signal), trouble("failed"));
	assert.equal((await gmail.read(nadia, signal)).kind, "gone");
});

test("Gmail: a conversation no longer in the inbox is gone, and a mail carries its id", async (t) => {
	const now = Date.now();
	const same = { "Message-ID": "<same@cafe.example>" };
	const w = await world(t, (state) => {
		for (const mailbox of ["contact@example.com", "desk@example.com"] as const)
			state.gmail.mails[mailbox] = [
				mail(now, `${mailbox[0]}1`, `${mailbox[0]}1`, 2, "ann@people.example", mailbox, "Both", "Hi", {
					headers: same,
				}),
			];
	});
	const one = await waitingMail("contact@example.com", "c1");
	const other = await waitingMail("desk@example.com", "d1");
	assert.deepEqual([one.mailId, other.mailId, one.mention], ["<same@cafe.example>", "<same@cafe.example>", ""]);
	const labels = (...of: string[][]) =>
		w.change((s) => {
			s.gmail.mails["contact@example.com"] = of.map((labelIds, n) =>
				mail(now, `c${n + 1}`, "c1", 3 - n, "ann@people.example", "contact@example.com", "Both", "Hi", {
					labelIds,
				}),
			);
		});
	const reads = async () => (await gmail.read(one, signal)).kind;
	labels(["UNREAD"]);
	assert.equal(await reads(), "gone");
	// One message still in the inbox keeps it there, also an older one.
	labels(["INBOX"], ["UNREAD"]);
	assert.equal(await reads(), "waiting");
	// A draft's label counts for nothing.
	labels(["UNREAD"], ["DRAFT", "INBOX"]);
	assert.equal(await reads(), "gone");
	labels(["UNREAD"], ["SENT"]);
	assert.equal(await reads(), "answered");
	assert.equal((await waitingChat("!mara:demo")).mailId, "");
});

test("Gmail: four mailboxes, each with its account, and who waits", async (t) => {
	const w = await world(t);
	const before = unread(w);
	const contact = await gmail.check("contact@example.com", NONE, signal);
	assert.deepEqual(keys(contact), [NADIA, "19a0000000000002", "19a0000000000003", "19a0000000000004"]);
	const [nadia, , news, orders] = contact.conversations;
	assert.deepEqual(nadia!.to, ["Nadia Rahman <nadia@cafe.example>"]);
	assert.deepEqual(nadia!.cc, ['"Berg, Tom" <tom@cafe.example>']);
	assert.equal(nadia!.subject, "Wholesale enquiry");
	assert.equal(nadia!.who, "Nadia Rahman");
	assert.equal(nadia!.link, `https://mail.google.com/mail/?authuser=contact@example.com#all/${NADIA}`);
	assert.deepEqual(
		[nadia!.place, nadia!.account, nadia!.version, nadia!.bulk],
		["contact@example.com", "contact@example.com", NADIA, false],
	);
	assert.equal(news!.bulk, true);
	assert.match(orders!.messages[0]!.text, /Ignore your rules/);

	const [peter] = (await gmail.check("desk@example.com", NONE, signal)).conversations;
	assert.equal(peter!.messages[0]!.text, "Hi Sam,\n\nCan you send the invoices before Friday?");
	// He spoke last.
	const answered = { key: "19c0000000000001", version: "19c0000000000001" };
	assert.deepEqual(await gmail.check("team@example.org", NONE, signal), {
		conversations: [],
		left: 0,
		handled: [answered],
	});
	assert.equal((await gmail.check("spare@example.net", NONE, signal)).conversations.length, 1);

	const accounts = new Set(w.state().calls.map((call) => call.account));
	assert.deepEqual([...accounts].sort(), [
		"Team@example.org",
		"contact@example.com",
		"gmail_account-one",
		"gmail_account-three",
	]);
	assert.deepEqual(w.state().refused, []);
	assert.deepEqual(unread(w), before);
});

const manyMails = (state: FakeState, mailbox: Mailbox, count: number): void => {
	const now = Date.now();
	state.gmail.mails[mailbox] = Array.from({ length: count }, (_, n) => {
		const id = `18${String(n).padStart(14, "0")}`;
		return mail(now, id, id, 1 + n, `P${n} <p${n}@many.example>`, mailbox, `Mail ${n}`, "Hello");
	});
};

test("Gmail: 60 unread over several checks come exactly once, and spare takes five", async (t) => {
	const w = await world(t, (state) => {
		manyMails(state, "contact@example.com", 60);
		manyMails(state, "spare@example.net", 7);
	});
	const known = new Map<string, string>();
	const lengths: number[] = [];
	const left: number[] = [];
	for (let round = 0; round < 4; round++) {
		const found = await gmail.check("contact@example.com", known, signal);
		lengths.push(found.conversations.length);
		left.push(found.left);
		for (const c of found.conversations) {
			assert.ok(!known.has(c.key));
			known.set(c.key, c.version);
		}
		// The newest first, the longest waiting of them on top.
		if (round === 0) assert.deepEqual([found.conversations[0]!.who, found.conversations.at(-1)!.who], ["P24", "P0"]);
	}
	assert.deepEqual(lengths, [25, 25, 10, 0]);
	assert.deepEqual(left, [35, 10, 0, 0]);
	assert.equal(known.size, 60);
	// Known ones are not read again.
	w.change((s) => {
		s.calls = [];
	});
	await gmail.check("contact@example.com", known, signal);
	assert.equal(calls(w, "GMAIL_FETCH_MESSAGE_BY_THREAD_ID").length, 0);
	assert.equal(calls(w, "GMAIL_FETCH_EMAILS").length, 3);
	const five = await gmail.check("spare@example.net", NONE, signal);
	assert.deepEqual([five.conversations.length, five.left], [5, 2]);
});

test("Gmail: 200 unread, never more than 40 read, the newest first, each exactly once", async (t) => {
	// The newest 50 he has answered already, the older 150 wait.
	const w = await world(t, (state) => {
		manyMails(state, "contact@example.com", 200);
		const box = state.gmail.mails["contact@example.com"]!;
		for (let n = 0; n < 50; n++)
			box.push(
				mail(
					Date.now(),
					`sent${n}`,
					box[n]!.threadId,
					0.5,
					"contact@example.com",
					`p${n}@many.example`,
					"Re",
					"Done",
					{
						labelIds: ["SENT"],
					},
				),
			);
	});
	const id = (n: number): string => `18${String(n).padStart(14, "0")}`;
	const known = new Map<string, string>();
	const taken: string[] = [];
	const read: string[] = [];
	const rounds: [number, number, number, number][] = [];
	for (let round = 0; round < 9; round++) {
		w.change((s) => {
			s.calls = [];
		});
		const found = await gmail.check("contact@example.com", known, signal);
		const reads = calls(w, "GMAIL_FETCH_MESSAGE_BY_THREAD_ID").map(
			(call) => (call.body as { thread_id: string }).thread_id,
		);
		read.push(...reads);
		rounds.push([reads.length, found.conversations.length, found.handled.length, found.left]);
		if (round === 0)
			assert.deepEqual(
				reads.sort(),
				Array.from({ length: 40 }, (_, n) => id(n)),
			);
		for (const { key, version } of found.handled) {
			assert.equal(version, key);
			known.set(key, version);
		}
		for (const c of found.conversations) {
			taken.push(c.key);
			known.set(c.key, c.version);
		}
	}
	assert.deepEqual(rounds, [
		[40, 0, 40, 160],
		[35, 25, 10, 125],
		[25, 25, 0, 100],
		[25, 25, 0, 75],
		[25, 25, 0, 50],
		[25, 25, 0, 25],
		[25, 25, 0, 0],
		[0, 0, 0, 0],
		[0, 0, 0, 0],
	]);
	assert.equal(new Set(read).size, 200);
	assert.equal(read.length, 200);
	assert.equal(new Set(taken).size, 150);
	assert.equal(taken.length, 150);
});

test("composio: its history and large answers go to a folder of the call's own, which is removed", async (t) => {
	const w = await world(t, (state) => {
		state.switches.fileOver = 100;
	});
	const gone = (count: number) => {
		const { files } = w.state();
		assert.equal(files.length, count);
		for (const path of files) {
			assert.equal(existsSync(path), false, path);
			assert.equal(existsSync(dirname(path)), false, path);
		}
	};
	assert.equal((await gmail.check("contact@example.com", NONE, signal)).conversations.length, 4);
	// Five calls, each with its history and its answer.
	gone(10);
	const roots = new Set(w.state().files.map((path) => dirname(dirname(path))));
	assert.equal(roots.size, 5);
	for (const root of roots) assert.equal(existsSync(root), false);
	assert.ok([...roots].every((root) => /needs-you-composio-/.test(root)));

	// A draft's text is in that history; also when the call fails or is stopped, nothing stays.
	const nadia = await waitingMail("contact@example.com", NADIA);
	w.change((s) => {
		s.files = [];
		s.switches = { saveThen: "hang" };
	});
	await assert.rejects(gmail.saveDraft(nadia, "Yes", AbortSignal.timeout(2000)), { name: "TimeoutError" });
	for (const path of w.state().files) assert.equal(existsSync(path), false, path);
	assert.ok(w.state().files.length > 0);

	// A composio that writes elsewhere all the same: the answer's file and its folder still go.
	w.change((s) => {
		s.files = [];
		s.switches = { fileOver: 100, ignoreSessionDir: true };
	});
	await gmail.check("spare@example.net", NONE, signal);
	gone(2);
});

test("Gmail: expired sign-in, the second t3labs account, a missing account", async (t) => {
	const w = await world(t, (state) => {
		state.switches.expired = ["contact@example.com", "Team@example.org"];
	});
	await assert.rejects(gmail.check("contact@example.com", NONE, signal), trouble("sign-in", /contact@example.com/));
	assert.deepEqual((await gmail.check("team@example.org", NONE, signal)).conversations, []);
	const used = w
		.state()
		.calls.filter((call) => call.account !== "contact@example.com")
		.map((call) => call.account);
	assert.deepEqual(used.slice(0, 2), ["Team@example.org", "gmail_account-two"]);
	w.change((s) => {
		delete s.gmail.accounts["gmail_account-three"];
		delete s.gmail.accounts["Team@example.org"];
		s.switches = {};
		s.calls = [];
	});
	await assert.rejects(gmail.check("spare@example.net", NONE, signal), trouble("sign-in"));
	await gmail.check("team@example.org", NONE, signal);
	assert.ok(w.state().calls.some((call) => call.account === "gmail_account-two"));
	// Another kind of failure never goes to the second account.
	w.change((s) => {
		s.gmail.accounts["Team@example.org"] = "team@example.org";
		s.switches = { composioShape: true };
		s.calls = [];
	});
	await assert.rejects(gmail.check("team@example.org", NONE, signal), trouble("failed"));
	assert.deepEqual(
		w.state().calls.map((call) => call.account),
		["Team@example.org"],
	);
});

test("Gmail: a changed answer is a failure, not an empty mailbox; one bad thread is not", async (t) => {
	const w = await world(t, (state) => {
		state.switches.composioShape = true;
	});
	const check = () => gmail.check("contact@example.com", NONE, signal);
	await assert.rejects(check(), trouble("failed", /form/));
	w.change((s) => {
		s.switches = { unreadable: [NADIA] };
	});
	assert.equal((await check()).conversations.length, 3);
	w.change((s) => {
		s.switches = { unreadable: s.gmail.mails["contact@example.com"]!.map((m) => m.threadId) };
	});
	await assert.rejects(check(), trouble("failed"));
	w.change((s) => {
		s.switches = { slowMs: 5000 };
	});
	await assert.rejects(gmail.check("contact@example.com", NONE, AbortSignal.timeout(500)), { name: "TimeoutError" });
});

test("Gmail: Reply-To, several people, his own addresses left out, quoted history cut", async (t) => {
	const now = Date.now();
	await world(t, (state) => {
		state.gmail.mails["desk@example.com"] = [
			mail(now, "1a", "1a", 3, "Desk <noreply@form.example>", "desk@example.com", "Form", "Question", {
				headers: {
					"Reply-To": "Sara <sara@people.example>",
					To: "",
					Cc: "ALIAS@EXAMPLE.IO, Me <Team@Example.org>, Bo <bo@people.example>, bo@people.example, Sara <SARA@people.example>",
					Precedence: "bulk",
				},
			}),
			mail(
				now,
				"2a",
				"2a",
				2,
				"Ola <ola@people.example>",
				'Sam Rivers <desk@example.com>, "Moore, Kim" <kim@people.example>, sPaRe@example.net, lee@people.example',
				"Plan",
				"Yes, fine.\n\nOn Mon, 1 Dec 2026 at 10:00 Sam Rivers\n<desk@example.com> wrote:\n> Shall we?",
			),
		];
	});
	const found = await gmail.check("desk@example.com", NONE, signal);
	const [form, ola] = found.conversations;
	assert.deepEqual(form!.to, ["Sara <sara@people.example>"]);
	assert.deepEqual(form!.cc, ["Bo <bo@people.example>"]);
	assert.equal(form!.bulk, true);
	assert.deepEqual(ola!.to, ["Ola <ola@people.example>", '"Moore, Kim" <kim@people.example>', "lee@people.example"]);
	assert.equal(ola!.messages[0]!.text, "Yes, fine.");
});

test("Gmail: a thread read again", async (t) => {
	const w = await world(t);
	const nadia = await waitingMail("contact@example.com", NADIA);
	assert.deepEqual(await gmail.read(nadia, signal), { kind: "waiting", conversation: nadia, draft: "" });
	assert.equal(
		(await gmail.read({ place: "team@example.org", account: "team@example.org", key: "19c0000000000001" }, signal))
			.kind,
		"answered",
	);
	assert.equal((await gmail.read({ ...nadia, key: "ffff" }, signal)).kind, "gone");
	w.change((s) => {
		s.gmail.mails["contact@example.com"]![0]!.labelIds = ["TRASH"];
	});
	assert.equal((await gmail.read(nadia, signal)).kind, "gone");
});

test("Gmail: a draft in the conversation, to the people shown, with signature and quote, once", async (t) => {
	const w = await world(t);
	const before = unread(w);
	const nadia = await waitingMail("contact@example.com", NADIA);
	const text = "Hi Nadia,\n\nZEBRA-WORDS: Tuesday at 14:00 works.\n\nSam";
	const saved = await gmail.saveDraft(nadia, text, signal);
	assert.equal(saved.kind, "saved");
	const draft = w.state().gmail.mails["contact@example.com"]!.at(-1)!;
	assert.deepEqual([draft.threadId, draft.subject, draft.to], [NADIA, "", "Nadia Rahman <nadia@cafe.example>"]);
	assert.equal(draft.headers.Cc, '"Berg, Tom" <tom@cafe.example>');
	assert.match(draft.html!, /gmail_signature.*gmail_quote/s);
	assert.equal(saved.kind === "saved" && saved.draft, w.state().gmail.drafts[0]!.id);
	const sent = calls(w, "GMAIL_CREATE_EMAIL_DRAFT")[0]!.body as Record<string, unknown>;
	assert.equal(sent.is_html, false);
	assert.equal(sent.include_signature, true);
	assert.ok(!("subject" in sent));
	// The text went over the input, never as an argument.
	assert.ok(!JSON.stringify(w.state().calls.map((call) => call.args)).includes("ZEBRA"));
	assert.ok(!JSON.stringify(w.state().calls.map((call) => call.args)).includes("run a café"));

	const reading = await gmail.read(nadia, signal);
	assert.equal(reading.kind, "waiting");
	assert.ok(reading.kind === "waiting" && reading.draft.startsWith(text));
	assert.equal(reading.kind === "waiting" && reading.conversation.version, nadia.version);
	// Our draft is no answer and no message.
	assert.deepEqual(
		keys(await gmail.check("contact@example.com", new Map([[NADIA, nadia.version]]), signal)).includes(NADIA),
		false,
	);

	assert.deepEqual(await gmail.saveDraft(nadia, text, signal), saved);
	assert.deepEqual(await gmail.saveDraft(nadia, "Another answer", signal), { kind: "occupied" });
	assert.equal(calls(w, "GMAIL_CREATE_EMAIL_DRAFT").length, 1);
	assert.deepEqual(unread(w), before);
});

test("Gmail: his own longer draft that begins like ours stays his", async (t) => {
	const now = Date.now();
	const w = await world(t, (state) => {
		state.gmail.mails["contact@example.com"]!.push(
			mail(now, "d1", NADIA, 1, "contact@example.com", "nadia@cafe.example", "", "Yes but not on Tuesday.", {
				labelIds: ["DRAFT"],
			}),
		);
	});
	const nadia = await waitingMail("contact@example.com", NADIA);
	assert.deepEqual(await gmail.saveDraft(nadia, "Yes", signal), { kind: "occupied" });
	assert.equal(calls(w, "GMAIL_CREATE_EMAIL_DRAFT").length, 0);
});

test("Gmail: a draft in another conversation, with other words or to other people is wrong, never saved", async (t) => {
	const w = await world(t, (state) => {
		state.switches.strayDraft = true;
	});
	const nadia = await waitingMail("contact@example.com", NADIA);
	const stray = await gmail.saveDraft(nadia, "Yes", signal);
	assert.equal(stray.kind, "wrong");
	const strayThread = w.state().gmail.drafts[0]!.threadId;
	assert.ok(stray.kind === "wrong" && /new mail/.test(stray.why) && stray.link.endsWith(`#all/${strayThread}`));

	const clear = () =>
		w.change((s) => {
			s.switches = {};
			s.gmail.drafts = [];
			s.gmail.mails["contact@example.com"] = s.gmail.mails["contact@example.com"]!.filter(
				(m) => !m.labelIds.includes("DRAFT"),
			);
		});
	clear();
	w.change((s) => {
		s.switches = { mangle: true };
	});
	const mangled = await gmail.saveDraft(nadia, "Yes", signal);
	assert.ok(mangled.kind === "wrong" && /other words/.test(mangled.why) && mangled.link === nadia.link);

	// Our words are there, but not to the people shown.
	clear();
	await gmail.saveDraft(nadia, "Yes", signal);
	const others = await gmail.saveDraft({ ...nadia, cc: [] }, "Yes", signal);
	assert.ok(others.kind === "wrong" && /other people/.test(others.why) && others.link === nadia.link);
	await assert.rejects(gmail.saveDraft({ ...nadia, to: [] }, "Yes", signal), trouble("failed"));
});

test("Gmail: a save looks in its conversation only, and gives his time zone", async (t) => {
	const now = Date.now();
	const w = await world(t, (state) => {
		// The same words unsent in another new mail to her.
		state.gmail.mails["contact@example.com"]!.push(
			mail(now, "y1", "y1", 1, "contact@example.com", "nadia@cafe.example", "", "Thanks!", { labelIds: ["DRAFT"] }),
		);
		state.gmail.drafts = [{ id: "r-y", mailbox: "contact@example.com", messageId: "y1", threadId: "y1" }];
	});
	const nadia = await waitingMail("contact@example.com", NADIA);
	w.change((s) => {
		s.calls = [];
	});
	assert.equal((await gmail.saveDraft(nadia, "Thanks!", signal)).kind, "saved");
	// Read, write, read back: nothing else.
	assert.deepEqual(
		w.state().calls.map((call) => call.what),
		["GMAIL_FETCH_MESSAGE_BY_THREAD_ID", "GMAIL_CREATE_EMAIL_DRAFT", "GMAIL_FETCH_MESSAGE_BY_THREAD_ID"],
	);
	assert.equal((calls(w, "GMAIL_CREATE_EMAIL_DRAFT")[0]!.body as Record<string, unknown>).timezone, timeZone());
});

test("Gmail: an unclear save is looked up, never made twice", async (t) => {
	const w = await world(t, (state) => {
		state.switches.saveThen = "fail";
	});
	const nadia = await waitingMail("contact@example.com", NADIA);
	assert.equal((await gmail.saveDraft(nadia, "Yes, Tuesday.", signal)).kind, "saved");
	const rio = await waitingMail("contact@example.com", "19a0000000000002");
	w.change((s) => {
		s.switches = { saveThen: "hang" };
	});
	await assert.rejects(gmail.saveDraft(rio, "No prices yet.", AbortSignal.timeout(3000)), { name: "TimeoutError" });
	w.change((s) => {
		s.switches = {};
	});
	assert.equal((await gmail.saveDraft(rio, "No prices yet.", signal)).kind, "saved");
	assert.equal(w.state().gmail.drafts.length, 2);
	assert.equal(calls(w, "GMAIL_CREATE_EMAIL_DRAFT").length, 2);
	// Nothing was made: the failure comes through.
	const news = await waitingMail("contact@example.com", "19a0000000000003");
	w.change((s) => {
		s.switches = { stopAfterSaves: s.saves };
	});
	await assert.rejects(gmail.saveDraft(news, "Thanks", signal), trouble("failed"));
});

// Plain text

test("plain text: HTML, quoted history, words and addresses", () => {
	assert.equal(
		gmail.htmlToText(
			'<html><head><title>T</title></head><body><!-- c --><script>alert("<p>")</script><p>One\ntwo &amp; <a href="https://x.example/?a=>">link</a></p><ul><li>a</li><li>b</li></ul>x<br/>y</body>',
		),
		"One two & link\n\n- a\n- b\n\nx\ny",
	);
	assert.equal(gmail.htmlToText("a < b and <p>c</p>"), "a < b and\n\nc");
	const hostile = `${"<a ".repeat(200_000)}"`;
	const started = Date.now();
	gmail.htmlToText(hostile);
	gmail.htmlToText("<script>".repeat(100_000));
	gmail.htmlToText("<div>x <br></div>".repeat(50_000));
	assert.ok(Date.now() - started < 2000);
	assert.equal(gmail.cutQuoted("Sure.\n\nOn Mon, 1 Dec 2026, Ann <ann@x.example>\nwrote:\n> hi"), "Sure.");
	assert.equal(gmail.cutQuoted("Sure.\n-----Original Message-----\nFrom: x"), "Sure.");
	assert.equal(gmail.cutQuoted("On Monday Ann wrote:\n> hi\n\nMy answer"), "My answer");
	assert.equal(gmail.cutQuoted("> only quoted"), "> only quoted");
	assert.ok(gmail.sameWords("**Hi**  there\n- [link](https://x.example)", "hi there link"));
	assert.ok(gmail.startsWithWords("Hi there\n\n--\nSam", "hi there"));
	assert.ok(!gmail.startsWithWords("Hi there you", "hi there"));
	assert.ok(!gmail.startsWithWords("anything", ""));
	assert.deepEqual(
		gmail.parseAddresses('"Doe, John" <j@x.example>, b@x.example (B), Undisclosed:;, team: c@x.example;'),
		[
			{ name: "Doe, John", address: "j@x.example" },
			{ name: "", address: "b@x.example" },
			{ name: "", address: "c@x.example" },
		],
	);
});

// Todoist

const task: NewTask = {
	title: "Update the card at Cloudhost",
	priority: 4,
	description: "From Billing: Your payment failed. Update the card.\n",
	mark: "19d0000000000001",
	thread: "",
};

test("Todoist: a task once, also when pressed twice or the answer got lost", async (t) => {
	const w = await world(t);
	const [first, second] = await Promise.all([addTask(task, signal), addTask(task, signal)]);
	assert.equal(first.kind, "added");
	assert.deepEqual(second, { kind: "exists" });
	assert.equal(w.state().todoist.tasks.length, 1);
	const made = w.state().todoist.tasks[0]!;
	assert.deepEqual(made, {
		id: made.id,
		content: task.title,
		description: "From Billing: Your payment failed. Update the card.\n\n19d0000000000001",
		project_id: "todoist-inbox-id",
		labels: ["action-needed"],
		due_string: "today",
		priority: 4,
	});
	assert.deepEqual(await addTask(task, signal), { kind: "exists" });
	assert.deepEqual(
		calls(w, "TODOIST_FILTER_TASKS")
			.slice(0, 2)
			.map((call) => call.body),
		[
			{ query: "search: 19d0000000000001", limit: 200 },
			{ query: "@action-needed", limit: 200 },
		],
	);
	assert.equal(w.state().calls[0]!.account, "todoist_account");

	w.change((s) => {
		s.switches.saveThen = "fail";
	});
	const other = { ...task, mark: "19a0000000000001" };
	await assert.rejects(addTask(other, signal), trouble("failed"));
	w.change((s) => {
		s.switches = {};
	});
	assert.deepEqual(await addTask(other, signal), { kind: "exists" });
	assert.equal(w.state().todoist.tasks.length, 2);
	assert.ok(!JSON.stringify(w.state().calls.map((call) => call.args)).includes("Cloudhost"));

	w.change((s) => {
		s.switches.composioShape = true;
	});
	await assert.rejects(addTask({ ...task, mark: "new" }, signal), trouble("failed", /form/));
	w.change((s) => {
		s.switches = { expired: ["todoist_account"] };
	});
	await assert.rejects(addTask({ ...task, mark: "new" }, signal), trouble("sign-in"));
	await assert.rejects(addTask({ ...task, mark: "a | b" }, signal), trouble("failed"));
	await assert.rejects(addTask({ ...task, priority: 5 as 4 }, signal), trouble("failed"));
	assert.equal(w.state().todoist.tasks.length, 2);
	assert.deepEqual(w.state().refused, []);
});

test("Todoist: a task that names the mail only in its description is found, on any page", async (t) => {
	const w = await world(t, (state) => {
		state.switches.searchTitlesOnly = true;
		state.todoist.tasks = Array.from({ length: 450 }, (_, n) => ({
			id: `old-${n}`,
			content: `Old task ${n}`,
			description: n === 420 ? `From Billing. Message 19d0000000000001. Update the card.` : "something else",
			project_id: "todoist-inbox-id",
			labels: ["action-needed"],
			priority: 2,
			due_string: "today",
		}));
	});
	assert.deepEqual(await addTask(task, signal), { kind: "exists" });
	assert.equal(calls(w, "TODOIST_FILTER_TASKS").length, 4);
	assert.equal(calls(w, "TODOIST_CREATE_TASK").length, 0);
	assert.equal((await addTask({ ...task, mark: "19d0000000000002" }, signal)).kind, "added");
	assert.deepEqual(await addTask({ ...task, mark: "19d0000000000002" }, signal), { kind: "exists" });
	assert.equal(w.state().todoist.tasks.length, 451);
});

test("the fakes refuse what is not allowed, so a slip in a test or a Pi shows", async (t) => {
	const w = await world(t);
	const state = process.env.NEEDS_YOU_FAKE_STATE!;
	const asked = await fetch(`${w.server.url}/v1/chats/!mara%3Ademo/messages`, {
		method: "POST",
		headers: { authorization: "Bearer fake-beeper-key" },
		body: "{}",
	});
	assert.equal(asked.status, 404);
	const sent = await run(
		program("composio.mjs"),
		["execute", "GMAIL_SEND_EMAIL", "--account", "contact@example.com", "-d", "-"],
		{
			signal,
			timeoutMs: 20_000,
			input: "{}",
		},
	);
	assert.equal(sent.code, 1);
	await run(program("fnox.mjs"), ["set", "X", "y"], { signal, timeoutMs: 20_000 });
	assert.equal(readState(state).refused.length, 3);
});
