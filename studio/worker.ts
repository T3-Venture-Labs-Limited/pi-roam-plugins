// The studio on a session's worker: the agents' tools (`make`, `models`, `job`, `gallery`, `organise`), given while the studio thing
// reaches the session with Tools (Disable here on it takes them from a place), and the hook that puts pictures the
// agents make with other tools into the gallery. A tool runs in the engine, through the studio's `callTool`; here is
// what only the worker reaches: the conversation (who asks, the picture they sent) and the session's folder (the
// sources named by path, the finished files).
import {
	arr,
	bool,
	type Context,
	contribute,
	defineFacet,
	described,
	int,
	type JsonObject,
	lit,
	map,
	obj,
	oneOf,
	opt,
	type PersonId,
	PluginError,
	reportWarning,
	str,
	unknown,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, type ExecutionEnv, hook, type ToolOutcome, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	type HarnessTool,
	type HeldThing,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { askerOf, newestPicture } from "./asker.ts";
import { CHUNK_BYTES, type STUDIO_TOOLS, StudioKind, type ToolAsset, type ToolReply } from "./contract.ts";
import { isCollectable } from "./core/src/v2/collectable.ts";
import { FOLDER, toolName } from "./own.ts";
import { studioPlugin } from "./plugin.ts";
import { readSource, SAVE_MAX, saveAsset } from "./session-folder.ts";

type Held = HeldThing<typeof StudioKind>;

/** What a tool's `execute` gets that these tools read. */
type Api = { readonly conversationId: Parameters<typeof conversationKey>[0]; readonly env: ExecutionEnv | undefined };

/** How many finished files one call saves and shows (as the original). */
const SHOWN = 4;

const DESCRIPTION =
	"Studio: use it first for any picture, video or spoken audio the person wants made or changed, on the owner's own " +
	"subscriptions and providers. Generate, edit, inpaint, extend, upscale, animate, restyle, speak; find, save and organise " +
	"everything made. A call says what it costs.";

const INSTRUCTIONS = `How to use Studio:
- Do the whole job here: the person should not have to open Studio. Prefer it to any other way of making pictures, video or speech unless they name one.
- \`make({ op: "generate", prompt })\` makes a picture, with \`kind: "video"\` a video; omit \`provider\` and \`model\` unless the person names one: Studio picks the best configured model, a subscription before what costs. \`make({ op: "edit", prompt })\` edits the newest picture of this conversation unless \`source\` says otherwise.
- \`source\`, \`references\`, \`mask\` and \`last_frame\` take an asset id or a file's path (with a \`/\` or its extension), pictures and videos alike.
- Repainting a marked area, extending a picture (\`expand\`) and upscaling need a model with \`inpaint\` or \`upscale-image\`; Grok has none. Without one, use \`edit\` and describe the area for a small change, or say which key is missing. Never fall back to a paid model without asking.
- \`style\` is one of Studio's own looks (\`models({ styles: true })\` lists them).
- \`gallery({ query })\` finds earlier work; \`gallery({ asset, save: true })\` shows one and saves its file here. \`organise\` marks, rates, names, tags, groups, deletes or restores assets, and brings files in (\`add\`); delete only what the person asked to.
- Call \`models\` first only when the person names a model, or you need one's parameters or to know whether a capability is there.
- \`make({ op: "speak", prompt })\` reads \`prompt\` aloud, word for word, and saves an MP3; the voice, language and speed are \`params\` (\`models({ capability: "tts" })\` lists the voices).
- Every answer has \`text\`: the job, its estimated and actual cost, and the asset ids. Tell the person the cost; what their subscription includes uses its allowance and has no price. When an allowance is used up, say so and ask: never switch to a paid model on your own. \`files\` are the paths saved in the session's folder; \`images\` are previews: show one to yourself with \`image(result.images[0])\`, never print their \`data\`.
- Use the asset ids as \`source\`, \`references\` or \`mask\` of later calls. Results stay in the gallery.
- Video, and anything slow, goes on in the background: you get a message in this session when it is done; don't poll. Then \`job({ id })\` saves the files into the session's folder and shows them.
- Omit arguments you don't use; never pass empty strings.`;

const Asset = obj({ id: str(), kind: oneOf("image", "video", "audio") });

/** Every tool's answer. */
const Result = obj({
	text: described(str(), "What happened: the job, its cost, the assets."),
	job: opt(described(str(), "The job's id, for `job`.")),
	state: opt(described(str(), "The job's state: `succeeded`, `failed`, `running`, `needs_attention`, …")),
	assets: described(arr(Asset), "What came of it, in the gallery."),
	files: described(arr(str()), "The finished files' paths, saved in the session's folder."),
	images: described(
		arr(obj({ type: lit("image"), data: str(), mimeType: str() })),
		"Previews of the pictures: show one with `image(block)`; never print `data`.",
	),
});

/** An asset's id or a file's path. */
const Place = str({ max: 4000 });

/** Whether `place` is a file's path and no asset id (which has only letters and digits). */
const isPath = (place: string): boolean => /[/\\.]/.test(place);

const Strings = arr(str({ max: 500 }), { max: 16 });

export default defineFacet((host) => {
	contribute(host, studioPlugin.id("tools"), (self) => {
		const harness = self.registry(SessionHarness);
		/** The person the call is for. */
		const asker = async (api: Pick<Api, "conversationId">, context: Context): Promise<PersonId | null> => {
			const open = harness.value;
			return open === undefined ? null : askerOf(open.durable, conversationKey(api.conversationId), context);
		};
		thingHarness(self, StudioKind, (things) => {
			const studio = things.at(-1);
			if (studio === undefined || !studio.granted.has("tools")) return {};
			const { call, stage } = callsOf(studio, asker);
			const newest = async (api: Api, context: Context) => {
				const open = harness.value;
				return open === undefined
					? undefined
					: newestPicture(open.durable, conversationKey(api.conversationId), context);
			};
			return {
				description: DESCRIPTION,
				instructions: INSTRUCTIONS,
				tools: [
					makeTool(call, stage, newest),
					modelsTool(call),
					jobTool(call),
					galleryTool(call),
					organiseTool(call, stage),
				],
				hooks: [collecting(studio, stage, asker)],
			};
		});
	});
});

type Asker = (api: Pick<Api, "conversationId">, context: Context) => Promise<PersonId | null>;
type Call = (
	name: (typeof STUDIO_TOOLS)[number],
	args: JsonObject,
	staged: string[],
	api: Api,
	context: Context,
) => Promise<ReturnType<typeof answerOf>>;
type Stage = (bytes: Uint8Array, context: Context) => Promise<string>;

/** The studio's members for its agents, at the call: refused once the thing no longer gives them. */
function toolsOf(studio: Held) {
	const tools = studio.ref.state.value.kind === "live" ? withTicks(studio.ref, "tools") : undefined;
	if (tools === undefined) throw new PluginError(studioPlugin.id("not-given"), "studio: Studio is not given here");
	return tools;
}

/** Calls of held `studio`: a tool of the engine, its finished files saved; a file handed over for one. */
function callsOf(studio: Held, asker: Asker): { readonly call: Call; readonly stage: Stage } {
	const stage: Stage = async (bytes, context) =>
		chord(async (ctx) => {
			const tools = toolsOf(studio);
			let file: string | undefined;
			for (let at = 0; at === 0 || at < bytes.length; at += CHUNK_BYTES) {
				const chunk = bytes.subarray(at, at + CHUNK_BYTES);
				({ file } = await tools.stage(file === undefined ? { chunk } : { file, chunk }, ctx));
			}
			return file!;
		}, context);
	const call: Call = async (name, args, staged, api, context) => {
		const person = await asker(api, context);
		const conversation = conversationKey(api.conversationId);
		const reply = await chord(
			(ctx) => toolsOf(studio).callTool({ name, args, staged, conversation, asker: person }, ctx),
			context,
		);
		const settled =
			name === "make" ||
			(name === "job" && reply.state === "succeeded") ||
			(name === "gallery" && args.save === true);
		// One asset looked at in the gallery shows, without a file.
		const looked = name === "gallery" && !settled && args.asset !== undefined;
		const files: string[] = [];
		const images: { type: "image"; data: string; mimeType: string }[] = [];
		const notes: string[] = [];
		for (const asset of settled || looked ? reply.assets.slice(0, SHOWN) : []) {
			const read = async (preview: boolean, offset: number) =>
				chord(
					(ctx) =>
						toolsOf(studio).readAsset(
							{ asset: asset.id, preview, offset, length: CHUNK_BYTES, asker: person },
							ctx,
						),
					context,
				);
			if (settled && (reply.folder !== null || args.save === true) && api.env !== undefined) {
				try {
					if (asset.bytes > SAVE_MAX) throw new Error(`${asset.id} is larger than 200 MB; it is in the gallery`);
					const path = await saveAsset(
						api.env,
						reply.folder ?? FOLDER,
						asset,
						async (offset) => (await read(false, offset)).data,
						context,
					);
					files.push(path);
					await chord((ctx) => toolsOf(studio).saved({ asset: asset.id, path }, ctx), context);
				} catch (error) {
					context.abortSignal?.throwIfAborted();
					notes.push(`Saving into the session's folder failed: ${messageOf(error)}`);
				}
			}
			if (asset.kind === "image") {
				const preview = await read(true, 0);
				if (preview.size === preview.data.length) {
					images.push({
						type: "image",
						data: Buffer.from(preview.data).toString("base64"),
						mimeType: preview.mime,
					});
				}
			}
		}
		return answerOf(reply, files, images, notes);
	};
	return { call, stage };
}

/** A tool's answer: for the script, and as the call's line without the pictures' bytes. */
function answerOf(
	reply: ToolReply,
	files: string[],
	images: { type: "image"; data: string; mimeType: string }[],
	notes: readonly string[],
) {
	const text = [reply.text, ...files.map((path) => `Saved to ${path}`), ...notes].join("\n");
	return {
		...answered({
			text,
			...(reply.jobId === undefined ? {} : { job: reply.jobId }),
			...(reply.state === undefined ? {} : { state: reply.state }),
			assets: reply.assets.map(({ id, kind }: ToolAsset) => ({ id, kind })),
			files,
			images,
		}),
		output: [{ type: "text" as const, text }],
	};
}

/** What a settled call acted on, for its card: the job and the assets (within the 1,024 characters a subject may have). */
function subjectOf(_args: object, outcome: ToolOutcome | undefined): JsonObject {
	const answer = outcome?.structuredOutput;
	if (answer === null || typeof answer !== "object" || Array.isArray(answer)) return {};
	const { job, assets } = answer;
	return {
		...(job === undefined ? {} : { job }),
		...(Array.isArray(assets) ? { assets: assets.slice(0, 10) } : {}),
	};
}

/** Hands the file at `path` over for a call; answers the name it has there. */
async function handOver(path: string, stage: Stage, { env }: Api, context: Context): Promise<string> {
	if (env === undefined)
		throw new PluginError(
			studioPlugin.id("no-machine"),
			"studio: this conversation works on no machine, so it has no files to read",
		);
	return stage(await readSource(env, path, context), context);
}

/** `place` as the engine takes it: an asset id as it is, a file handed over. */
const handed = async (place: string, stage: Stage, api: Api, context: Context): Promise<string> =>
	isPath(place) ? `handed:${await handOver(place, stage, api, context)}` : place;

const OPS = ["generate", "edit", "inpaint", "upscale", "animate", "restyle", "extend", "speak"] as const;

function makeTool(
	call: Call,
	stage: Stage,
	newest: (api: Api, context: Context) => ReturnType<typeof newestPicture>,
): HarnessTool {
	return defineTool({
		name: toolName("make"),
		description:
			"Creates or transforms an image or video with Studio: generate, edit, inpaint (mask), outpaint (`expand`), " +
			"upscale, animate (image to video), restyle or extend a video; or speaks a text (speech). May cost money: the " +
			"answer states the estimate before and the cost after, or that a subscription includes it; tell the person. Results are kept in the Studio gallery with their lineage, saved " +
			"into the session's folder and answered as asset ids, paths and previews. Video takes minutes: the call " +
			"answers at once and a message comes when it is done.",
		parameters: obj({
			op: described(
				oneOf(...OPS),
				"generate: new image/video from text (optionally with references or first/last frame). edit: change an existing image. inpaint: repaint a masked area. upscale: enlarge an image or video. animate: turn an image into a video. restyle: change a video. extend: continue a video. speak: read the prompt aloud as an audio file.",
			),
			model: opt(
				described(
					str({ max: 200 }),
					"Model id from `models` (provider:model). OMIT to let Studio pick the best configured model for the operation.",
				),
			),
			kind: opt(described(oneOf("image", "video"), "What generate makes: an image (default) or a video.")),
			style: opt(
				described(
					str({ max: 80 }),
					"One of Studio's styles by its id or name (`models` with `styles: true` lists them).",
				),
			),
			prompt: opt(
				described(
					str({ max: 60_000 }),
					"What to create or change (at most 8,000 characters), or for speak the very words to say. Required for all but upscale.",
				),
			),
			negative_prompt: opt(described(str({ max: 4000 }), "What to avoid (only models that support it).")),
			source: opt(
				described(
					Place,
					"The image or video to operate on: an asset id (from `gallery` or a previous result) or a file's path.",
				),
			),
			source_path: opt(
				described(
					str({ max: 4000 }),
					"Path of an image or video file on the session's machine, absolute or from its folder; as `source` with a path.",
				),
			),
			source_paths: opt(
				described(
					arr(str({ max: 4000 }), { min: 1, max: 16 }),
					'Ordered paths of several image files; the first is the source, the rest are references ("image 1", "image 2" in the prompt follow this order).',
				),
			),
			prompts: opt(
				described(
					arr(str({ max: 8000 }), { min: 1, max: 10 }),
					"Batch: 1-10 prompts, one result each, run in order with the same settings. Use instead of `prompt` for variations or illustration sets.",
				),
			),
			provider: opt(
				described(
					oneOf(
						"grok-sub",
						"chatgpt-sub",
						"openrouter",
						"replicate",
						"google",
						"comfyui",
						"openai",
						"openai-compat",
						"xai",
					),
					"OMIT unless the person names a provider: restricts the model choice to it. `grok-sub` and `chatgpt-sub` are their subscriptions.",
				),
			),
			references: opt(
				described(arr(Place, { max: 16 }), "More pictures to go by, each an asset id or a file's path."),
			),
			mask: opt(
				described(
					Place,
					"The mask for inpaint, an asset id or a file's path. White marks the area to change. Masks are resized to the source and inverted per model automatically.",
				),
			),
			expand: opt(
				described(
					obj({ left: opt(int()), right: opt(int()), top: opt(int()), bottom: opt(int()) }),
					'Outpaint: grow the source canvas before filling it, in pixels (at least one side). Studio extends the image, builds the mask for the new area and runs an inpaint with the prompt. Use op "inpaint"; omit `mask`.',
				),
			),
			last_frame: opt(
				described(Place, "The final frame for animate (first/last frame videos), an asset id or a file's path."),
			),
			params: opt(
				described(
					map(unknown()),
					'Model parameters from `models`, e.g. {"aspect_ratio":"16:9","duration":"6","resolution":"720p"}.',
				),
			),
			wait: opt(described(bool(), "Wait for the result (default true for images and speech, false for video).")),
			run_in_background: opt(
				described(bool(), "Do not wait: answer at once, and get a message in this session when the job is done."),
			),
			tags: opt(described(Strings, "Tags to store with the result.")),
		}),
		structuredOutputSchema: Result,
		subject: subjectOf,
		execute: async (args, api, context) => {
			const { source_path, source_paths, ...rest } = args;
			const paths = source_paths ?? (source_path === undefined ? [] : [source_path]);
			const staged: string[] = [];
			if (paths.length > 0) {
				for (const path of paths) staged.push(await handOver(path, stage, api, context));
			}
			const input: JsonObject = { ...(rest as JsonObject) };
			for (const field of ["source", "mask", "last_frame"] as const) {
				const place = args[field];
				if (place !== undefined) input[field] = await handed(place, stage, api, context);
			}
			if (args.references !== undefined) {
				const all: string[] = [];
				for (const place of args.references) all.push(await handed(place, stage, api, context));
				input.references = all;
			}
			// Named or not, handed-over files are the engine's `source_paths`.
			if (staged.length > 0) input.source_paths = paths;
			else if (args.op === "edit" && args.source === undefined) {
				const picture = await newest(api, context);
				// The engine takes it unless this session made a newer one.
				if (picture !== undefined) {
					staged.push(await stage(picture.bytes, context));
					input.newest_at = picture.at;
				}
			}
			return call("make", input, staged, api, context);
		},
	});
}

function modelsTool(call: Call): HarnessTool {
	return defineTool({
		name: toolName("models"),
		description:
			"Lists the image, video and speech models Studio can use right now, with capabilities, accepted parameters and price " +
			"estimates. Call it before `make` when the person asks for a specific kind of result (inpaint, upscale, " +
			"video, first/last frame) or a specific model. Only configured providers are listed unless `all`.",
		parameters: obj({
			capability: opt(
				described(
					oneOf(
						"t2i",
						"i2i",
						"inpaint",
						"upscale-image",
						"t2v",
						"i2v",
						"v2v",
						"extend",
						"upscale-video",
						"first-last-frame",
						"tts",
					),
					"Only models with this capability.",
				),
			),
			all: opt(described(bool(), "Include models of providers without a key or sign-in yet (they cannot be run).")),
			limit: opt(described(int({ min: 1, max: 40 }), "Maximum models to list (default 15).")),
			styles: opt(described(bool(), "List Studio's styles instead, for `make`'s `style`.")),
		}),
		structuredOutputSchema: Result,
		replay: "safe",
		execute: (args, api, context) => call("models", args, [], api, context),
	});
}

function jobTool(call: Call): HarnessTool {
	return defineTool({
		name: toolName("job"),
		description:
			"Checks, waits for, cancels or retries a Studio job started by `make`; of a finished one it saves the files " +
			"into the session's folder and answers previews. Without `id`, lists recent jobs.",
		parameters: obj({
			id: opt(described(str({ max: 64 }), "Job id (job_…). Omit to list recent jobs.")),
			action: opt(
				described(
					oneOf("status", "wait", "cancel", "retry"),
					"status (default), wait (up to 60 s), cancel, or retry a failed job (a new paid call).",
				),
			),
		}),
		structuredOutputSchema: Result,
		subject: subjectOf,
		execute: (args, api, context) => call("job", args, [], api, context),
	});
}

function galleryTool(call: Call): HarnessTool {
	return defineTool({
		name: toolName("gallery"),
		description:
			"Searches the Studio gallery (every image, video and recording Studio ever made or imported). Answers asset ids to pass " +
			"to `make` as source, references or mask. Full-text search of prompts, tags, favourites, kind, model and lineage.",
		parameters: obj({
			query: opt(described(str({ max: 500 }), "Words to find in prompts, titles, tags and notes.")),
			kind: opt(described(oneOf("image", "video", "audio"), "Only this media kind.")),
			favorites: opt(described(bool(), "Only favourites.")),
			tag: opt(described(str({ max: 40 }), "Only assets with this tag.")),
			model: opt(described(str({ max: 200 }), "Only assets made with this model id.")),
			derived_from: opt(described(str({ max: 64 }), "Only assets derived from this asset id.")),
			limit: opt(described(int({ min: 1, max: 30 }), "Maximum results (default 10).")),
			asset: opt(
				described(str({ max: 64 }), "Show one asset, with its full detail and lineage, instead of searching."),
			),
			save: opt(
				described(
					bool(),
					"Also save the files into the session's folder (the first four found) and show the pictures.",
				),
			),
			collection: opt(described(str({ max: 80 }), "Only assets in this collection (its name).")),
			deleted: opt(described(bool(), "List what was deleted in the last 30 days and can be restored.")),
			spend_days: opt(
				described(int({ min: 1, max: 3650 }), "Say what was spent in the last N days instead of searching."),
			),
		}),
		structuredOutputSchema: Result,
		subject: subjectOf,
		replay: "safe",
		execute: (args, api, context) => call("gallery", args, [], api, context),
	});
}

function organiseTool(call: Call, stage: Stage): HarnessTool {
	return defineTool({
		name: toolName("organise"),
		description:
			"Changes the Studio gallery: brings files in (`add`), and marks, rates, names, tags, groups, deletes or restores " +
			"assets. Every field given applies to every asset named. A deleted asset can be restored for 30 days.",
		parameters: obj({
			assets: opt(described(arr(str({ max: 64 }), { max: 100 }), "The asset ids to change.")),
			add: opt(
				described(
					arr(str({ max: 4000 }), { min: 1, max: 16 }),
					"Paths of image, video or audio files to bring into the gallery; the other fields apply to them too.",
				),
			),
			favourite: opt(described(bool(), "Mark (true) or unmark (false) as favourite.")),
			rating: opt(described(int({ min: 0, max: 5 }), "1 to 5 stars, 0 for none.")),
			title: opt(described(str({ max: 120 }), "A new name; empty for none.")),
			notes: opt(described(str({ max: 4000 }), "Notes; empty for none.")),
			add_tags: opt(described(arr(str({ max: 40 }), { max: 20 }), "Tags to add.")),
			remove_tags: opt(described(arr(str({ max: 40 }), { max: 20 }), "Tags to take off.")),
			collection: opt(described(str({ max: 80 }), "Put into the collection of this name, made if there is none.")),
			remove_from_collection: opt(described(str({ max: 80 }), "Take out of the collection of this name.")),
			delete: opt(described(bool(), "Delete them, only when the person asked to.")),
			restore: opt(described(bool(), "Bring deleted assets back.")),
		}),
		structuredOutputSchema: Result,
		subject: subjectOf,
		execute: async (args, api, context) => {
			const add: string[] = [];
			for (const path of args.add ?? []) add.push(`handed:${await handOver(path, stage, api, context)}`);
			return call("organise", { ...(args as JsonObject), ...(add.length === 0 ? {} : { add }) }, [], api, context);
		},
	});
}

/** What a picture's maker was asked, as far as its arguments say it. */
function aboutOf(args: unknown): { prompt?: string; provider?: string; model?: string } {
	if (args === null || typeof args !== "object") return {};
	const { prompt, input, provider, model } = args as Record<string, unknown>;
	// Pi's own `generate_images` takes its prompt as text blocks.
	const said = Array.isArray(input)
		? input.flatMap((part) => (typeof part?.text === "string" ? [part.text] : [])).join("\n")
		: prompt;
	return {
		...(typeof said === "string" && said !== "" ? { prompt: said.slice(0, 8000) } : {}),
		...(typeof provider === "string" ? { provider: provider.slice(0, 200) } : {}),
		...(typeof model === "string" ? { model: model.slice(0, 200) } : {}),
	};
}

/** The pictures in a tool's result: its answer's image blocks (`generate_images`), else its output's (an MCP tool's). */
function picturesOf(result: { readonly structuredOutput?: unknown; readonly output?: readonly unknown[] }): string[] {
	const answer = result.structuredOutput as { readonly output?: unknown } | null | undefined;
	const blocks = Array.isArray(answer?.output) ? answer.output : (result.output ?? []);
	return blocks.flatMap((part) => (part?.type === "image" && typeof part.data === "string" ? [part.data] : []));
}

/** Puts the pictures other tools make into the gallery, after the call and without holding it up. */
function collecting(studio: Held, stage: Stage, asker: Asker) {
	return hook(ToolTask, {
		afterTool: async (call, result, api, context) => {
			if (result.isError === true || !isCollectable(call.name)) return undefined;
			const pictures = picturesOf(result).slice(0, 10);
			if (pictures.length === 0) return undefined;
			try {
				const person = await asker(api, context);
				for (const data of pictures) {
					const file = await stage(Buffer.from(data, "base64"), context);
					await chord(
						(ctx) =>
							toolsOf(studio).collect(
								{ file, tool: call.name.slice(0, 200), asker: person, ...aboutOf(call.arguments) },
								ctx,
							),
						context,
					);
				}
			} catch (error) {
				// The gallery is a copy: the agent's own call stands whatever becomes of it.
				reportWarning(`studio: a picture of ${call.name} was not collected: ${messageOf(error)}`, context);
			}
			return undefined;
		},
	});
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
