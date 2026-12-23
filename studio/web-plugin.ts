// The studio's name maker on the page: its side pane, which only `/v1/web`'s maker declares.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { StudioPlace } from "./core/src/client/page/studio-store.ts";

/** The maker of the plugin's names on the page. */
export const studioWeb = plugin("superdao.studio");

/** The workbench beside a session's conversation. */
export const StudioPane = studioWeb.sidePart<StudioPlace>("pane");
