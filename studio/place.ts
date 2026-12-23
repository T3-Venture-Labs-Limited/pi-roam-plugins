// The workbench's piece of the address: its mode, and the asset open over the gallery (`gallery/01MAE…`), so Back closes
// a picture and a reload shows it again. A bare address is wherever the person was.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { MODES, type Mode, type StudioPlace } from "./core/src/client/page/studio-store.ts";

const ASSET = /^[0-9A-Za-z_-]{8,64}$/;

export const studioRoute: RouteShape<StudioPlace> = {
	parse: ([mode, asset, ...rest]) => {
		if (mode === undefined) return { value: {}, inner: [] };
		if (!(MODES as readonly string[]).includes(mode) || rest.length > 0) return undefined;
		if (asset !== undefined && (mode !== "gallery" || !ASSET.test(asset))) return undefined;
		return { value: { mode: mode as Mode, ...(asset === undefined ? {} : { asset }) }, inner: [] };
	},
	format: ({ mode, asset }) => (mode === undefined ? [] : asset === undefined ? [mode] : [mode, asset]),
};
