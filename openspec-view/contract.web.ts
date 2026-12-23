// The plugin's names on the page: its view beside a session's chat.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { PaneSpot } from "./spot.ts";

const openspecWeb = plugin("superdao.openspec");

/** The OpenSpec view beside a session's chat. */
export const PlanningPane = openspecWeb.sidePart<PaneSpot | undefined>("pane");
