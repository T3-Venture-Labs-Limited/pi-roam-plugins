// The Generative UI tools kind (`superdao.genui.tools`): whether a place's agents are told of the live components and get
// the tools for writing them (`superdao__genui__tools__guide`, `…__validate`), one switch each. The plugin seeds one in
// Pi, so every session has them unless a place hides it or a nearer one overrides it.

import type { IdOf } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { genuiPlugin } from "./plugin.ts";

/** The tools' switches, in the order Settings shows them. */
export const GENUI_SWITCHES = ["guide", "validate"] as const;

/** The tools: one switch per tool; Use gives the agents those switched on. */
export const GenuiToolsKind = genuiPlugin.thing("tools", toolSwitches(GENUI_SWITCHES, "Generative UI"));

/** A Generative UI tools thing's id. */
export type GenuiToolsId = IdOf<typeof GenuiToolsKind>;
