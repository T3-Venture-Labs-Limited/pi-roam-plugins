#!/usr/bin/env node
// A composio that is only the state file named by NEEDS_YOU_FAKE_STATE, behaving like the real one for the actions
// the plugin may use: large answers go to a file, a history of what each call was given is written beside them in the
// folder COMPOSIO_SESSION_DIR names, a missing account exits 1, and Gmail adds a signature and the quoted mail to a
// draft, stores it as HTML, and starts a new conversation for a wrong thread id or a subject. Any other action or form
// of the command is refused and recorded.

import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { changeState } from "./state.ts";

const file = process.env.NEEDS_YOU_FAKE_STATE;
if (!file) {
	process.stderr.write("NEEDS_YOU_FAKE_STATE is not set\n");
	process.exit(2);
}

const argv = process.argv.slice(2);
const [command, slug, accountFlag, account, dataFlag, dash] = argv;

async function input() {
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(chunk);
	return Buffer.concat(chunks).toString();
}

const sent = await input();
let args;
try {
	args = JSON.parse(sent);
} catch {
	args = sent;
}

const ACTIONS = {
	GMAIL_FETCH_EMAILS: fetchEmails,
	GMAIL_FETCH_MESSAGE_BY_THREAD_ID: fetchThread,
	GMAIL_LIST_DRAFTS: listDrafts,
	GMAIL_CREATE_EMAIL_DRAFT: createDraft,
	TODOIST_FILTER_TASKS: filterTasks,
	TODOIST_CREATE_TASK: createTask,
	SLACK_FETCH_CONVERSATION_HISTORY: radar,
	TYPEFULLY_LIST_DRAFTS: listSocial,
	TYPEFULLY_GET_DRAFT: getSocial,
	TYPEFULLY_CREATE_DRAFT: createSocial,
	TYPEFULLY_UPDATE_DRAFT: updateSocial,
	TYPEFULLY_INITIALIZE_MEDIA_UPLOAD: beginUpload,
	TYPEFULLY_GET_MEDIA_STATUS: mediaStatus,
};

const call = { program: "composio", what: slug ?? "", args: argv, account: account ?? "", body: args };
const state = changeState(file, (now) => {
	now.calls.push(call);
	return now;
});
const { switches } = state;

// As the real one: a session's folder under the one the environment names, with every call's input in its history.
const root = switches.ignoreSessionDir ? undefined : process.env.COMPOSIO_SESSION_DIR;
const session = root ? join(root, "ses_fake") : undefined;
if (session) {
	mkdirSync(session, { recursive: true });
	const history = join(session, "session-history.jsonl");
	appendFileSync(history, `${JSON.stringify({ slug, arguments: args })}\n`);
	changeState(file, (now) => now.files.push(history));
}

function fail(message, code = 1) {
	process.stderr.write(`${message}\n`);
	process.exit(code);
}

function refuse() {
	changeState(file, (now) => now.refused.push(call));
	fail("The fake does not do this");
}

const error = (text) => ({ successful: false, error: text, data: {}, logId: "log_fake" });
const ok = (data) => ({ successful: true, data, error: null, logId: "log_fake" });

if (
	command !== "execute" ||
	accountFlag !== "--account" ||
	dataFlag !== "-d" ||
	dash !== "-" ||
	argv.length !== 6 ||
	!Object.hasOwn(ACTIONS, slug)
)
	refuse();
if (switches.stopAfterSaves !== undefined && state.saves >= switches.stopAfterSaves) fail("Network is unreachable");
const todoist = slug.startsWith("TODOIST_");
const social = slug.startsWith("TYPEFULLY_");
const slack = slug.startsWith("SLACK_");
const mailbox = state.gmail.accounts[account];
const known = todoist
	? account === state.todoist.account
	: social
		? account === state.typefully.account
		: slack
			? account === "slack_account"
			: mailbox !== undefined;
if (!known) fail(`No connected account matched "${account}" for toolkit`);

function headersOf(mail) {
	return [
		{ name: "From", value: mail.sender },
		{ name: "To", value: mail.to },
		// The same mail in two mailboxes has the same one.
		...(mail.headers["Message-ID"] ? [] : [{ name: "Message-ID", value: `<${mail.messageId}@mail.example>` }]),
		...(mail.subject ? [{ name: "Subject", value: mail.subject }] : []),
		...Object.entries(mail.headers).map(([name, value]) => ({ name, value })),
	];
}

const base64 = (text) => Buffer.from(text).toString("base64url");

const rendered = (html) =>
	html
		.replace(/<(style|script)[\s\S]*?<\/\1>/g, "")
		.replace(/<br\s*\/?>|<\/div>/g, "\n")
		.replace(/<[^>]*>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&")
		.trim();

function shown(mail, full) {
	const payload = full
		? mail.html !== undefined && mail.text === ""
			? {
					mimeType: "multipart/alternative",
					headers: headersOf(mail),
					body: { size: 0 },
					parts: [
						{
							mimeType: "text/html",
							partId: "0",
							filename: "",
							body: { data: base64(mail.html), size: mail.html.length },
						},
					],
				}
			: {
					mimeType: "text/plain",
					headers: headersOf(mail),
					body: { data: base64(mail.text), size: mail.text.length },
					filename: "",
					partId: "",
				}
		: { mimeType: "text/plain", headers: [] };
	const text = full && !mail.noMessageText ? mail.text || rendered(mail.html ?? "") : "";
	return {
		attachmentList: [],
		display_url: `https://mail.example/${mail.messageId}`,
		labelIds: mail.labelIds,
		messageId: mail.messageId,
		messageText: text,
		messageTimestamp: mail.messageTimestamp,
		payload,
		preview: { body: text.slice(0, 80), subject: mail.subject },
		sender: mail.sender,
		subject: mail.subject,
		threadId: mail.threadId,
		to: mail.to,
	};
}

const offsetPage = (items, size, token) => {
	const from = Number(token || 0);
	return { items: items.slice(from, from + size), next: from + size < items.length ? String(from + size) : undefined };
};

function fetchEmails() {
	const wanted = "in:inbox is:unread -category:promotions -category:social newer_than:21d";
	if (args.query !== wanted) refuse();
	const found = (state.gmail.mails[mailbox] ?? [])
		.filter(
			(mail) =>
				["INBOX", "UNREAD"].every((label) => mail.labelIds.includes(label)) &&
				!mail.labelIds.some((label) => label === "CATEGORY_PROMOTIONS" || label === "CATEGORY_SOCIAL") &&
				Date.now() - Date.parse(mail.messageTimestamp) < 21 * 86_400_000,
		)
		.sort((a, b) => (a.messageTimestamp < b.messageTimestamp ? 1 : -1));
	const page = offsetPage(found, args.max_results ?? 1, args.page_token);
	return ok({
		messages: page.items.map((mail) => shown(mail, args.verbose !== false)),
		...(page.next ? { nextPageToken: page.next } : {}),
		resultSizeEstimate: found.length,
	});
}

function fetchThread() {
	const messages = (state.gmail.mails[mailbox] ?? []).filter((mail) => mail.threadId === args.thread_id);
	if (switches.threadError) return error(switches.threadError);
	if (switches.unreadable?.includes(args.thread_id)) return error("500 Backend Error");
	if (messages.length === 0 || switches.vanishes?.includes(args.thread_id))
		return error("404 Client Error: Requested entity was not found.");
	const page = offsetPage(messages, switches.threadPage ?? messages.length, args.page_token);
	return ok({
		display_url: `https://mail.example/${args.thread_id}`,
		historyId: "1",
		messages: page.items.map((mail) => shown(mail, true)),
		...(page.next ? { nextPageToken: page.next } : {}),
		threadId: args.thread_id,
	});
}

function listDrafts() {
	const drafts = state.gmail.drafts.filter((draft) => draft.mailbox === mailbox);
	const page = offsetPage(drafts, args.max_results ?? 1, args.page_token);
	return ok({
		display_url: "https://mail.example/drafts",
		drafts: page.items.map((draft) => ({ id: draft.id, message: { id: draft.messageId, threadId: draft.threadId } })),
		...(page.next ? { next_page_token: page.next } : {}),
	});
}

const escaped = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function createDraft() {
	return changeState(file, (now) => {
		now.gmail.mails[mailbox] ??= [];
		const mails = now.gmail.mails[mailbox];
		const thread = mails.filter((mail) => mail.threadId === args.thread_id && !mail.labelIds.includes("DRAFT"));
		const last = thread.at(-1);
		const number = now.next++;
		const messageId = `19f${String(number).padStart(13, "0")}`;
		// A wrong thread id or any subject: Gmail quietly starts a new conversation.
		const own = last !== undefined && !args.subject && !now.switches.strayDraft;
		const signature = args.include_signature === false ? "" : (now.gmail.signatures[mailbox] ?? "");
		const words = now.switches.mangle ? `Not yours. ${args.body}` : args.body;
		let html = `<div dir="ltr">${escaped(words).replace(/\n/g, "<br/>\n")}</div>`;
		if (signature) html += `<br/><div class="gmail_signature">${escaped(signature)}</div>`;
		if (last !== undefined)
			html += `<br/><div class="gmail_quote"><div>On Mon, 1 Dec 2026 at 10:00 UTC, ${escaped(last.sender)} wrote:<br/></div><blockquote>${escaped(last.text || rendered(last.html ?? "")).replace(/\n/g, "<br/>")}</blockquote></div>`;
		const draft = {
			messageId,
			threadId: own ? args.thread_id : messageId,
			labelIds: ["DRAFT"],
			messageTimestamp: new Date().toISOString(),
			sender: mailbox,
			to: [args.recipient_email, ...(args.extra_recipients ?? [])].filter(Boolean).join(", "),
			subject: args.subject ?? "",
			headers: args.cc?.length ? { Cc: args.cc.join(", ") } : {},
			text: "",
			html,
		};
		mails.push(draft);
		const id = `r-${number}`;
		now.gmail.drafts.push({ id, mailbox, messageId, threadId: draft.threadId });
		now.saves++;
		return ok({ id, message: { id: messageId, threadId: draft.threadId } });
	});
}

function filterTasks() {
	const search = /^search: (.+)$/.exec(args.query ?? "");
	const label = /^@(.+)$/.exec(args.query ?? "");
	if (search === null && label === null) refuse();
	const text = (task) => (switches.searchTitlesOnly ? task.content : `${task.content}\n${task.description}`);
	const found = state.todoist.tasks.filter((task) =>
		search ? text(task).includes(search[1]) : task.labels.includes(label[1]),
	);
	const page = offsetPage(found, args.limit ?? 50, args.cursor);
	return ok({ next_cursor: page.next ?? null, results: page.items });
}

function createTask() {
	return changeState(file, (now) => {
		const task = { id: `task-${now.next++}`, ...args };
		now.todoist.tasks.push(task);
		now.saves++;
		return ok(task);
	});
}

function radar() {
	return ok({ messages: state.radar, has_more: false });
}

/** Only his two sets, and never a time. */
function checkSocial() {
	if (![100001, 100002].includes(args.social_set_id) || "publish_at" in args) refuse();
}

const shownSocial = (draft) => ({
	id: draft.id,
	draft_id: draft.id,
	draft_title: draft.title,
	platforms: draft.platforms,
	preview: "",
	updated_at: draft.edited ?? "2026-12-22T08:00:00.000Z",
	x_post_enabled: draft.platforms.x?.enabled === true,
	linkedin_post_enabled: draft.platforms.linkedin?.enabled === true,
	private_url: `https://typefully.com/?d=${draft.id}&a=${draft.set}`,
	scheduled_date: draft.status === "draft" ? null : (draft.time ?? "2027-01-01T09:00:00Z"),
	scratchpad_text: draft.notes,
	social_set_id: draft.set,
	status: draft.status,
});

function listSocial() {
	checkSocial();
	const all = state.typefully.drafts
		.filter(
			(draft) => draft.set === args.social_set_id && (args.status === undefined || draft.status === args.status),
		)
		.reverse();
	const from = args.offset ?? 0;
	return ok({ count: all.length, results: all.slice(from, from + (args.limit ?? 10)).map(shownSocial) });
}

function getSocial() {
	checkSocial();
	const found = state.typefully.drafts.find(({ id, set }) => id === args.draft_id && set === args.social_set_id);
	return found === undefined ? error("404 not found") : ok(shownSocial(found));
}

function createSocial() {
	checkSocial();
	return changeState(file, (now) => {
		const draft = {
			id: now.next++,
			set: args.social_set_id,
			title: args.draft_title,
			notes: args.scratchpad_text,
			platforms: args.platforms,
			status: "draft",
		};
		now.typefully.drafts.push(draft);
		now.saves++;
		return ok(shownSocial(draft));
	});
}

function updateSocial() {
	checkSocial();
	return changeState(file, (now) => {
		const draft = now.typefully.drafts.find(({ id }) => id === args.draft_id);
		// As the real one: the posts given take the place of those there.
		Object.assign(draft.platforms, args.platforms);
		return ok(shownSocial(draft));
	});
}

function beginUpload() {
	checkSocial();
	return changeState(file, (now) => {
		const id = `media-${now.next++}`;
		now.typefully.media.push({ id, set: args.social_set_id, file: args.file_name, looks: 0 });
		return ok({ media_id: id, upload_url: `${now.typefully.uploads}/${id}` });
	});
}

function mediaStatus() {
	checkSocial();
	return changeState(file, (now) => {
		const media = now.typefully.media.find(({ id }) => id === args.media_id);
		media.looks++;
		const status = now.switches.mediaFails ? "failed" : media.looks > 1 ? "ready" : "processing";
		return ok({ media_id: media.id, status });
	});
}

if (switches.slowMs) await sleep(switches.slowMs);
if (switches.stderr) fail(switches.stderr);
let envelope;
if (switches.expired?.includes(account))
	envelope = error("401 Unauthorized: invalid_grant, token has been expired or revoked");
else if (switches.composioShape) envelope = ok({ items: [] });
else envelope = ACTIONS[slug]();

const saving = slug === "GMAIL_CREATE_EMAIL_DRAFT" || slug === "TODOIST_CREATE_TASK";
if (saving && envelope.successful && switches.saveThen === "fail") fail("request timed out");
if (slug === "TYPEFULLY_CREATE_DRAFT" && envelope.successful && switches.typefullyLost) fail("request timed out");
if (saving && envelope.successful && switches.saveThen === "hang") await sleep(30_000);

let text = JSON.stringify(envelope);
if (text.length > (switches.fileOver ?? 20_000)) {
	const path = join(session ?? mkdtempSync(join(tmpdir(), "adhoc_")), `${slug}_OUTPUT.json`);
	writeFileSync(path, text);
	changeState(file, (now) => now.files.push(path));
	text = JSON.stringify({
		successful: envelope.successful,
		error: envelope.error,
		logId: envelope.logId,
		storedInFile: true,
		tokenCount: Math.ceil(text.length / 4),
		sizeBytes: text.length,
		outputFilePath: path,
	});
}
process.stdout.write(text);
process.exitCode = envelope.successful ? 0 : 1;
