// Gmail, Todoist, Typefully and one Slack channel, through the `composio` command. Every call goes through here and only
// the actions listed below exist for this plugin: none of them sends, publishes, marks or removes anything. What an action is given goes over the program's
// input, as every program on the laptop can read arguments. No error carries what composio wrote.
//
// composio keeps a history of what each call was given (a draft's text among it) and puts large answers in files, both
// in its artifact folder, and has no switch against it. It does take that folder from the environment, so each call gets
// a private one of its own that is removed when the call is over.

import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { composioPath } from "../env.ts";
import { TYPEFULLY } from "../profile.ts";
import { type Ran, RunError, run } from "./run.ts";
import { PlaceError } from "./types.ts";

/** Everything this plugin may ask composio to do. */
export const COMPOSIO_ACTIONS = [
	"GMAIL_FETCH_EMAILS",
	"GMAIL_FETCH_MESSAGE_BY_THREAD_ID",
	"GMAIL_LIST_DRAFTS",
	"GMAIL_CREATE_EMAIL_DRAFT",
	"TODOIST_FILTER_TASKS",
	"TODOIST_CREATE_TASK",
	"SLACK_FETCH_CONVERSATION_HISTORY",
	"TYPEFULLY_LIST_DRAFTS",
	"TYPEFULLY_GET_DRAFT",
	"TYPEFULLY_CREATE_DRAFT",
	"TYPEFULLY_UPDATE_DRAFT",
	"TYPEFULLY_INITIALIZE_MEDIA_UPLOAD",
	"TYPEFULLY_GET_MEDIA_STATUS",
] as const;

/** The only Typefully sets there are for this plugin: one of each side. */
export const TYPEFULLY_SETS = [TYPEFULLY.sets.personal, TYPEFULLY.sets.company] as const;
/** What a call to Typefully may say beside the set. Never a time: `publish_at` publishes. */
const TYPEFULLY_SAYS: ReadonlySet<string> = new Set([
	"social_set_id",
	"draft_id",
	"media_id",
	"platforms",
	"draft_title",
	"scratchpad_text",
	"file_name",
	"limit",
	"order_by",
]);

/** Refuses a call to Typefully that names another set, or anything that isn't on the list above. */
function checkTypefully(action: string, args: Readonly<Record<string, unknown>>): void {
	const known = (TYPEFULLY_SETS as readonly unknown[]).includes(args.social_set_id);
	// A list may be asked by status and in pages; anywhere else a status could plan or publish.
	const says = (name: string) =>
		TYPEFULLY_SAYS.has(name) || (action === "TYPEFULLY_LIST_DRAFTS" && (name === "status" || name === "offset"));
	if (!known || !Object.keys(args).every(says))
		throw new PlaceError("failed", "That is not something this plugin may do");
}

export type ComposioAction = (typeof COMPOSIO_ACTIONS)[number];

/** What was asked for isn't there (any more). */
export class NotThere extends PlaceError {
	constructor(message: string) {
		super("failed", message);
		this.name = "NotThere";
	}
}

const TIMEOUT_MS = 90_000;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** How much of composio's words is looked at: the patterns get slow on long text. */
const MAX_SAID = 2000;
const SIGN_IN =
	/no connected account|not connected|connected account\b.{0,40}\b(expired|inactive|not found)|expired|invalid_grant|invalid credentials|unauthori[sz]ed|\b401\b|re-?authenticat|reconnect/i;
// Only Gmail's own word that the conversation isn't there: a tool, an account or anything else not found is a failure.
const GMAIL_SAYS = /requested entity was not found/i;
/** Other ways it can be said: about the thread, or 404 for its address. */
const NOT_THERE =
	/\bthread\b[^\n]{0,80}\bnot[ _]?found\b|\b404\b[^\n]{0,300}\/threads\/|\/threads\/[^\n]{0,300}\b404\b/i;
const OTHER_MISSING = /\b(tool|toolkit|action|account|connection|user)\b[^\n]{0,80}\bnot[ _]?found/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const changed = (): PlaceError => new PlaceError("failed", "Composio answered in a form this plugin doesn't know");

function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** The trouble that `said` (composio's own words, never passed on) stands for. */
function troubleOf(words: string, account: string, action: ComposioAction): PlaceError {
	const said = words.slice(0, MAX_SAID);
	if (SIGN_IN.test(said)) return new PlaceError("sign-in", `Sign in again: ${account} isn't connected in Composio`);
	// Google's reason beside its 404.
	const reason = /\b404\b/.test(said) && /\bnotFound\b/.test(said);
	const gone = GMAIL_SAYS.test(said) || (!OTHER_MISSING.test(said) && (reason || NOT_THERE.test(said)));
	if (action === "GMAIL_FETCH_MESSAGE_BY_THREAD_ID" && gone) return new NotThere("It isn't there any more");
	return new PlaceError("failed", `Composio could not do it for ${account}`);
}

/** The answer composio put in a file because it is large. The file is removed, also when it can't be read. */
async function stored(path: unknown): Promise<unknown> {
	if (typeof path !== "string" || !isAbsolute(path)) throw changed();
	try {
		if ((await stat(path)).size > MAX_FILE_BYTES) throw new PlaceError("failed", "Composio's answer is too large");
		return parsed(await readFile(path, "utf8"));
	} catch (error) {
		throw error instanceof PlaceError ? error : new PlaceError("failed", "Composio's answer could not be read");
	} finally {
		const folder = dirname(path);
		// Its own folder per call goes too; any other folder is not ours to remove.
		if (basename(folder).startsWith("adhoc_")) await rm(folder, { recursive: true, force: true });
		else await rm(path, { force: true });
	}
}

/** One action on one account: the answer's `data`, or a PlaceError. */
export async function callComposio(
	action: ComposioAction,
	account: string,
	args: Readonly<Record<string, unknown>>,
	signal: AbortSignal,
): Promise<Record<string, unknown>> {
	// The type says this already; a caller that got round the type is still refused here.
	if (!(COMPOSIO_ACTIONS as readonly string[]).includes(action))
		throw new PlaceError("failed", "That is not something this plugin may do");
	if (action.startsWith("TYPEFULLY_")) checkTypefully(action, args);
	if (!/^[A-Za-z0-9_][A-Za-z0-9._@+-]*$/.test(account)) throw new PlaceError("failed", "Not an account name");

	// Only this user can look into it.
	const folder = await mkdtemp(join(tmpdir(), "needs-you-composio-"));
	try {
		return await execute(action, account, args, folder, signal);
	} finally {
		// A failure to tidy up must not turn a saved draft into a failed one.
		await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
	}
}

/** The call itself, with `folder` for whatever composio writes down. */
async function execute(
	action: ComposioAction,
	account: string,
	args: Readonly<Record<string, unknown>>,
	folder: string,
	signal: AbortSignal,
): Promise<Record<string, unknown>> {
	let ran: Ran;
	try {
		ran = await run(composioPath(), ["execute", action, "--account", account, "-d", "-"], {
			input: JSON.stringify(args),
			signal,
			timeoutMs: TIMEOUT_MS,
			env: { ...process.env, COMPOSIO_SESSION_DIR: folder, COMPOSIO_RUN_OUTPUT_DIR: folder },
		});
	} catch (error) {
		if (error instanceof RunError) throw new PlaceError("failed", error.message);
		throw error;
	}
	let answer = parsed(ran.stdout);
	if (answer === undefined) {
		if (ran.code !== 0) throw troubleOf(ran.stderr, account, action);
		throw changed();
	}
	if (isRecord(answer) && answer.storedInFile === true) answer = await stored(answer.outputFilePath);
	if (!isRecord(answer) || typeof answer.successful !== "boolean") throw changed();
	const data = answer.data;
	if (!answer.successful || ran.code !== 0) {
		const detail = isRecord(data) ? `${data.status_code ?? ""} ${data.message ?? ""}` : "";
		throw troubleOf(`${JSON.stringify(answer.error ?? "")} ${detail} ${ran.stderr}`, account, action);
	}
	if (!isRecord(data)) throw changed();
	return data;
}
