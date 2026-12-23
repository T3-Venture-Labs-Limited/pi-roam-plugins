// The studio kind (`superdao.studio.studio`): the one media studio of the Pi, seeded at Pi. Its library, jobs and
// provider adapters live in the plugin's engine process (`engine-process.ts`); the thing is who may use them.
//
// Use (people, Editor) opens the workbench: making media spends the owner's money and the gallery is the owner's, so a
// guest of a session, who gets at most Participant on what comes down from Pi, has none of it, and neither has a Pi's
// Participant; the owner gives someone Studio by a role on this thing (Share). Configure (people, Admin) holds the
// settings and sees which keys there are; the keys themselves are the owner's Secrets. Tools (agents, Viewer) is what a session's agents call; who asked is checked at each call (`asker`,
// `may-use.ts`), and a place turns the tools off by Disable here on the thing. Data only: every facet imports it.
import {
	admin,
	arr,
	bool,
	bytes,
	described,
	editor,
	type IdOf,
	int,
	type JsonValue,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	type Schema,
	Server,
	type Static,
	str,
	type ThingId,
	union,
	unknown,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { studioPlugin } from "./plugin.ts";

/** The workbench, beside the sidebar. */
export const StudioView = studioPlugin.view("page");

/** The app it was before, kept for its old addresses. */
export const StudioApp = studioPlugin.app("app");

const Address = str({ max: 500 });
const Name = str({ max: 200 });

/** An OpenAI-compatible service: its id (part of its models' ids), what it is called, its address and its models. */
export const Channel = obj({
	id: str({ min: 1, max: 40, pattern: "^[a-z0-9][a-z0-9-]*$" }),
	label: Name,
	baseURL: Address,
	models: arr(Name, { max: 50 }),
});

/** An OpenAI-compatible service (see `Channel`). */
export type Channel = Static<typeof Channel>;

/** A ComfyUI workflow in API format (JSON text). */
export const Workflow = obj({
	name: str({ min: 1, max: 100 }),
	json: str({ max: 500_000 }),
	presetPrompt: opt(str({ max: 4000 })),
});

/** A ComfyUI workflow (see `Workflow`). */
export type Workflow = Static<typeof Workflow>;

/** The studio's settings; a field left out is the default. Never a key (`keys`). */
export const StudioConfig = obj({
	provider: opt(described(Name, "The provider tried first; empty: the best configured one.")),
	openrouterBaseURL: opt(Address),
	replicateBaseURL: opt(Address),
	/** Replicate models offered beside the known ones: `owner/name`, by commas. */
	replicatePinned: opt(str({ max: 600 })),
	googleBaseURL: opt(Address),
	googleModel: opt(Name),
	openaiBaseURL: opt(Address),
	openaiModel: opt(Name),
	xaiBaseURL: opt(Address),
	xaiModel: opt(Name),
	channels: opt(arr(Channel, { max: 20 })),
	comfyuiBaseURL: opt(Address),
	comfyuiWorkflows: opt(arr(Workflow, { max: 50 })),
	comfyuiActiveWorkflow: opt(str({ max: 100 })),
	saveToFolder: opt(bool()),
	folder: opt(str({ max: 200 })),
	captureAgentMedia: opt(bool()),
	/** The HyperFrames command's path; empty: the one on the server's PATH. */
	hyperframesCli: opt(str({ max: 300, pattern: "^[^\\0\\n\\r]*$" })),
	/** Whether HyperFrames may be fetched by npx when it isn't installed. */
	hyperframesNpx: opt(bool()),
});

/** The studio's settings (see `StudioConfig`). */
export type StudioConfig = Static<typeof StudioConfig>;

/** A key's name in the owner's Secrets. */
export const KeyRef = str({ min: 1, max: 120, pattern: "^[A-Z][A-Z0-9_]*$" });

/** The subscriptions Studio can use through Pi's own sign-ins. */
export const SignInService = oneOf("grok", "chatgpt");

/** A subscription Studio can use (see `SignInService`). */
export type SignInService = Static<typeof SignInService>;

/**
 * How a subscription stands: no sign-in in Pi (`none`), usable (`ready`), to be signed in again (`again`), on a plan that
 * makes no pictures (`plan`), or signed in at an address or with headers of its own, which only chats can use (`custom`).
 */
export const SignInStatus = obj({
	state: oneOf("none", "ready", "again", "plan", "custom"),
	plan: opt(str()),
	/** The sign-in's own thing in Pi, where it is signed in again. */
	thing: opt(str<ThingId>()),
});

/** How a subscription stands (see `SignInStatus`). */
export type SignInStatus = Static<typeof SignInStatus>;

export const SignIns = obj({ grok: SignInStatus, chatgpt: SignInStatus });

/** How each subscription stands. */
export type SignIns = Static<typeof SignIns>;

/** An asset as a tool answers it. */
export const ToolAsset = obj({
	id: str(),
	kind: oneOf("image", "video", "audio"),
	ext: str(),
	mime: str(),
	bytes: int(),
	sha256: str(),
});

/** An asset as a tool answers it (see `ToolAsset`). */
export type ToolAsset = Static<typeof ToolAsset>;

/** What a tool of the engine answers. */
export const ToolReply = obj({
	text: str(),
	jobId: opt(str()),
	state: opt(str()),
	assets: arr(ToolAsset),
	/** The folder inside the session's own where finished files go; `null`: they are not saved there. */
	folder: union([str(), nul()]),
});

/** What a tool of the engine answers (see `ToolReply`). */
export type ToolReply = Static<typeof ToolReply>;

/** The tools, by their names. */
export const STUDIO_TOOLS = ["make", "models", "job", "gallery", "organise"] as const;

/** Who a tool call is for: the person whose input the agents work on (`null`: none, an automation's or another agent's). */
const Asker = union([PersonId, nul()]);

/** How much of a library an import found, or there is here. */
const Counts = obj({
	assets: int(),
	images: int(),
	videos: int(),
	audio: int(),
	bytes: num(),
	collections: int(),
	jobs: int(),
	deleted: int(),
});

/** What an import would bring: the other library's counts and this one's; `null`: there is none to import. */
export const ImportPreview = union([obj({ from: str(), source: Counts, here: Counts }), nul()]);

/** What an import brought. */
export const ImportReport = obj({ source: Counts, before: Counts, after: Counts, added: int(), missingFiles: int() });

/** The most bytes one call moves (a file goes in as many calls as it takes). */
export const CHUNK_BYTES = 4 * 1024 * 1024;

/** The paths of the workbench's API whose bodies go over HTTP (a file, an archive): `sign` gives an address for one. */
export const BODY_PATHS = ["/assets/import", "/masks", "/assets/zip"] as const;

/**
 * The studio's id, for any signed-in person's page (an id says nothing of what they may do: the thing's own admission
 * does): someone let in on the studio alone sees no list at Pi that has it.
 */
export const StudioHere = studioPlugin.remote("here", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** The studio, and Pi's own id: where it lives, as links name it. */
	state: { studio: str<ThingId>(), pi: str<WorkspaceId>() },
});

/** The media studio: its settings and keys, the frames its open pages follow, and the agents' tools' server side. */
export const StudioKind = studioPlugin.thing("studio", {
	version: 1,
	state: {
		config: StudioConfig,
		/** The names of Studio's keys that are in the owner's Secrets, never a value. */
		keys: arr(KeyRef),
		signIns: SignIns,
		/** Why the engine does not run, `null` while it does or starts. */
		trouble: union([str(), nul()]),
	},
	events: {
		/** A change for open pages, as the workbench reads it: `{ event: "job" | "asset" | "models", data }`. */
		frames: unknown() as Schema<JsonValue>,
	},
	methods: {
		/** One call of the workbench's API (`path` with its query), its body and its answer JSON text. */
		request: method(
			obj({
				method: oneOf("GET", "POST", "PATCH", "DELETE"),
				path: str({ min: 1, max: 8000, pattern: "^/[a-z]" }),
				body: opt(str({ max: 4_000_000 })),
			}),
			obj({ status: int(), body: str() }),
		),
		/** The address of the media (`own.ts`' `MEDIA_PATH`) signed in as the caller for a day; `again`: a new one. */
		media: method(obj({ again: bool() }), obj({ url: str() })),
		/** An address for one request of one of `BODY_PATHS`, signed in as the caller. */
		sign: method(obj({ path: oneOf(...BODY_PATHS) }), obj({ url: str() })),
		/** Writes the fields given, the others kept; `null` puts one back to its default. */
		configure: method(obj({ patch: unknown() }), StudioConfig),
		/** Looks again which keys are in Secrets (a terminal's change is told to nobody) and how the sign-ins stand. */
		lookAgain: method(obj({})),
		importPreview: method(obj({}), ImportPreview),
		importLibrary: method(obj({}), ImportReport),
		/** Runs one tool of the engine for a session's agents. */
		callTool: method(
			obj({
				name: oneOf(...STUDIO_TOOLS),
				args: unknown(),
				staged: arr(str({ max: 40 }), { max: 16 }),
				conversation: ConversationKey,
				asker: Asker,
			}),
			ToolReply,
		),
		/** Hands a file over in pieces: the first call (no `file`) answers its name for the next ones and for `callTool`. */
		stage: method(obj({ file: opt(str({ max: 40 })), chunk: bytes({ max: CHUNK_BYTES }) }), obj({ file: str() })),
		/** `length` bytes of an asset from `offset`; `preview`: of a picture small enough for a model to look at. */
		readAsset: method(
			obj({
				asset: str({ max: 64 }),
				preview: bool(),
				offset: int({ min: 0 }),
				length: int({ min: 1, max: CHUNK_BYTES }),
				asker: Asker,
			}),
			obj({ mime: str(), size: int(), data: bytes() }),
		),
		/** Notes where an asset was saved in a session's folder. */
		saved: method(obj({ asset: str({ max: 64 }), path: str({ max: 4000 }) })),
		/** Puts a picture another tool made into the gallery (`file` from `stage`). */
		collect: method(
			obj({
				file: str({ max: 40 }),
				tool: str({ max: 200 }),
				prompt: opt(str({ max: 8000 })),
				provider: opt(str({ max: 200 })),
				model: opt(str({ max: 200 })),
				asker: Asker,
			}),
			obj({ outcome: str() }),
		),
	},
	ticks: {
		use: {
			label: messages.message("tickUse"),
			for: "people",
			gives: ["frames", "trouble", "signIns", "request", "media", "sign"],
			atLeast: editor,
		},
		manage: {
			label: messages.message("tickConfigure"),
			for: "people",
			gives: ["use", "config", "keys", "configure", "lookAgain", "importPreview", "importLibrary"],
			atLeast: admin,
		},
		tools: {
			label: messages.message("tickTools"),
			for: "agents",
			gives: ["callTool", "stage", "readAsset", "saved", "collect"],
			atLeast: viewer,
		},
	},
	seed: { name: "Studio", input: {} },
});

/** A studio's id. */
export type StudioId = IdOf<typeof StudioKind>;

/** A studio's id as a schema. */
export const StudioId = str<StudioId>();

/** What the session reads when its job ended: a small card naming what came of it. */
export type JobEnded = { job: string; state: string; op: string; assets: { id: string; kind: string }[] };

/** The entry a finished job places in the session that asked for it. */
export const JobEndedEntry = studioPlugin.entry<JobEnded>("job-ended");
