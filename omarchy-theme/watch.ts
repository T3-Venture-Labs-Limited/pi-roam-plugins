// Follows the Omarchy theme set on this machine. `omarchy theme set` replaces the whole `theme/` folder and then writes
// `theme.generation`, so the folder above is watched and read again shortly after its last change. From ohmydsh's
// packages/theme (MIT, Superdao).

import { type FSWatcher, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Colors } from "./contract.ts";
import { paletteOf } from "./omarchy.ts";

/** How long after a change the theme is read: one switch changes several files. */
const SETTLE_MS = 120;

/** How often a machine without the folder (no Omarchy yet) is looked at again. */
const RETRY_MS = 60_000;

/** Where Omarchy keeps the theme set now. */
export function omarchyFolder(env: NodeJS.ProcessEnv = process.env): string {
	if (env.SUPERDAO_OMARCHY_DIR) return env.SUPERDAO_OMARCHY_DIR;
	return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "omarchy", "current");
}

/** Tells `changed` the palette in `folder` now and after each switch (`undefined`: none to read); answers its stop. */
export function followOmarchy(folder: string, changed: (colors: Colors | undefined) => void, full = false): () => void {
	let watcher: FSWatcher | undefined;
	let timer: NodeJS.Timeout | undefined;
	let stopped = false;
	let reads = 0;
	const read = async () => {
		const mine = ++reads;
		const [text, shell, hypr, fonts] = await Promise.all(
			(full ? ["colors.toml", "shell.toml", "hyprland.lua", "unpacked/fontconfig.conf"] : ["colors.toml"]).map(
				(file) => readFile(join(folder, "theme", file), "utf8").catch(() => undefined),
			),
		);
		// A read overtaken by a later one, or by the stop, says nothing.
		if (!stopped && mine === reads)
			changed(text === undefined ? undefined : paletteOf(text, full, shell, hypr, fonts));
	};
	const later = (ms: number, run: () => void) => {
		clearTimeout(timer);
		if (!stopped) timer = setTimeout(run, ms).unref();
	};
	const attach = () => {
		watcher?.close();
		watcher = undefined;
		try {
			watcher = watch(folder, { persistent: false }, () => later(SETTLE_MS, () => void read()));
			watcher.on("error", () => later(RETRY_MS, attach));
		} catch {
			later(RETRY_MS, attach);
		}
		void read();
	};
	attach();
	return () => {
		stopped = true;
		clearTimeout(timer);
		watcher?.close();
	};
}
