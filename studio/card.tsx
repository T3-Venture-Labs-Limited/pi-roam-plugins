// The studio in a session's transcript: a call that made something shows its pictures under its line, live while the job
// runs (a video's minutes), and opens the workbench beside the conversation; a finished job's message shows the same.
// The media is the owner's: a reader without a role on the studio sees the call's words only.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CardCall, ItemCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback } from "react";
import { type JobEnded, STUDIO_TOOLS, type StudioId } from "./contract.ts";
import { applyIntent } from "./core/src/client/page/intents.ts";
import { placeNow } from "./core/src/client/page/studio-store.ts";
import type { StudioIntent } from "./core/src/client/studio-bus.ts";
import { studioBus } from "./core/src/client/studio-bus.ts";
import { StudioToolCard } from "./core/src/client/workbench/index.ts";
import { messages } from "./messages.ts";
import { toolName } from "./own.ts";
import { inStudio, useConnected, useStudio } from "./studio-view.tsx";
import { StudioPane } from "./web-plugin.ts";

/** The job and the assets of a call, as `subject()` kept them or its answer says. */
function madeBy(call: ItemCall): { readonly job?: string; readonly assets: readonly string[] } {
	const said = call.subject ?? {};
	const { job, assets } = said;
	const ids = Array.isArray(assets)
		? assets.flatMap((asset) =>
				asset !== null && typeof asset === "object" && !Array.isArray(asset) && typeof asset.id === "string"
					? [asset.id]
					: [],
			)
		: [];
	return { ...(typeof job === "string" ? { job } : {}), assets: ids };
}

/** What a call made: see the file's head. */
function MadeMedia({ call }: { readonly call: ItemCall }) {
	const { job, assets } = madeBy(call);
	if (job === undefined && assets.length === 0) return null;
	return <Media assets={assets} {...(job === undefined ? {} : { job })} />;
}

/** A finished job's message, below its sender line. */
export function JobEndedNote({ ended }: { readonly ended: JobEnded }) {
	return <Media assets={ended.assets.map(({ id }) => id)} job={ended.job} />;
}

function Media({ job, assets }: { readonly job?: string; readonly assets: readonly string[] }) {
	const { t } = useMessages(messages);
	const studio = useStudio();
	const connected = useConnected(studio.kind === "ready" ? studio.held.can.use : undefined);
	const open = useOpenStudio(studio.kind === "ready" ? studio : undefined);
	if (studio.kind === "none") return <span className="st-muted">{t("cardHidden")}</span>;
	if (studio.kind !== "ready" || connected === undefined) return null;
	return (
		<div data-studio-card="">
			<StudioToolCard assetIds={assets} jobId={job} onOpen={open} />
		</div>
	);
}

/** Opens the workbench for an intent: beside the conversation where there is room for a pane, else the studio's own view. */
function useOpenStudio(
	studio: { readonly studio: StudioId; readonly pi: WorkspaceId } | undefined,
): (intent: StudioIntent) => void {
	const side = useSessionSide();
	const { studio: thing, pi } = studio ?? {};
	const links = useLinks();
	return useCallback(
		(intent) => {
			applyIntent(intent);
			studioBus.emit(intent);
			const place = placeNow();
			if (side !== undefined) side.open(StudioPane, place);
			else if (thing !== undefined && pi !== undefined) {
				const { target, to } = inStudio({ studio: thing, pi }, place);
				links.open(target, to);
			}
		},
		[side, links, thing, pi],
	);
}

/** `make`'s words, naming what was asked for. */
function making(call: CardCall, done: boolean): Label {
	const args = call.args.kind === "object" ? call.args.value : {};
	const prompt = typeof args.prompt === "string" ? args.prompt : undefined;
	if (prompt === undefined || prompt === "")
		return { kind: "tool", verb: messages.message(done ? "cardMadeNothing" : "cardMakingNothing") };
	const short = prompt.length > 80 ? `${prompt.slice(0, 79)}…` : prompt;
	return { kind: "tool", verb: messages.message(done ? "cardMade" : "cardMaking", short), object: short };
}

/** Whether a gallery call was for the person: its files saved into the session's folder. */
const showsGallery = (args: CardCall["args"]): boolean => args.kind === "object" && args.value.save === true;

const CARDS: Readonly<Record<(typeof STUDIO_TOOLS)[number], ToolCard>> = {
	make: {
		describe: (call) => making(call, true),
		running: (call) => making(call, false),
		standalone: true,
		item: MadeMedia,
	},
	job: {
		describe: () => ({ kind: "tool", verb: messages.message("cardJob") }),
		standalone: (args) => args.kind === "object" && args.value.id !== undefined,
		item: MadeMedia,
	},
	models: { describe: () => ({ kind: "tool", verb: messages.message("cardModels") }) },
	// Media saved for the person show; what the agent only looks at or searches is its own.
	gallery: {
		describe: (call) =>
			showsGallery(call.args)
				? { kind: "tool", verb: messages.message("cardGallerySaved") }
				: { kind: "search", verb: messages.message("cardGallery") },
		standalone: showsGallery,
		item: ({ call }) => (showsGallery(call.args) ? <MadeMedia call={call} /> : null),
	},
	organise: { describe: () => ({ kind: "tool", verb: messages.message("cardOrganise") }) },
};

/** The tools' cards, by their installed names. */
export const STUDIO_CARDS = STUDIO_TOOLS.map((name) => ({ tool: toolName(name), card: CARDS[name] }));
