// Names only this plugin's facets share.
import { agentTool } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { STUDIO_TOOLS } from "./contract.ts";
import { StudioKind } from "./contract.ts";
import { studioPlugin } from "./plugin.ts";

/** The sessions its reader sees anywhere on the Pi, the newest first: what the workbench files new media under. */
export const RecentSessions = studioPlugin.selection("recent-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The workbench's HTTP API, a proxy to the engine's for an admitted person. */
export const API_PATH = studioPlugin.route("v2");

/** The installed name of tool `name`, as a script calls it. */
export const toolName = (name: (typeof STUDIO_TOOLS)[number]): string => agentTool(StudioKind.name, name);

/** The key of an OpenAI-compatible service's name: as it is in the owner's Secrets. */
export const channelKey = (id: string): string =>
	`STUDIO_OPENAI_COMPAT_KEY_${id.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;

/** The providers' own keys, by their names in the owner's Secrets. */
export const PROVIDER_KEYS = [
	"OPENROUTER_API_KEY",
	"REPLICATE_API_TOKEN",
	"GEMINI_API_KEY",
	"OPENAI_API_KEY",
	"XAI_API_KEY",
] as const;

/**
 * The media (`GET`, `?asset=<id>&as=file|thumb|poster&w=<width>`): one path for every asset, as an address signs a
 * person in for its path only, and an `<img>` carries no header.
 */
export const MEDIA_PATH = studioPlugin.route("media");

/** The folder inside a session's own where finished files go, unless the settings name another. */
export const FOLDER = "studio";
