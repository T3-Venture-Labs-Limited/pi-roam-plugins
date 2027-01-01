// Reads an Omarchy `colors.toml` as Omarchy does (its short names, ANSI names and fallbacks). From ohmydsh's
// packages/theme (MIT, Superdao), less what Pi doesn't use.

import { desktopDetails } from "./appearance.ts";
import { isHex, mix, normal } from "./color.ts";
import type { Colors } from "./contract.ts";

/** The `key = "value"` lines, the whole of what `colors.toml` uses. */
function parseToml(text: string): ReadonlyMap<string, string> {
	const found = new Map<string, string>();
	for (const raw of text.split(/\r?\n/)) {
		const line = /^\s*["']?([A-Za-z0-9_-]+)["']?\s*=\s*(?:"([^"]*)"|'([^']*)'|([^#\s]+))/.exec(raw);
		if (line !== null) found.set(line[1]!, line[2] ?? line[3] ?? line[4] ?? "");
	}
	return found;
}

/** The palette in `text`, a `colors.toml`; `undefined` without a usable background and foreground. */
export function paletteOf(text: string, full = false, shell = "", hypr = "", fonts = ""): Colors | undefined {
	const raw = parseToml(text);
	const get = (...names: string[]): string | undefined => {
		const value = names.map((name) => raw.get(name)).find(isHex);
		return value === undefined ? undefined : normal(value);
	};
	const background = get("background", "bg", "color0");
	const foreground = get("foreground", "fg", "color7");
	if (background === undefined || foreground === undefined) return undefined;
	const yellow = get("yellow", "color3") ?? "#ccaa33";
	const blue = get("blue", "color4") ?? "#3377cc";
	const orange = get("orange") ?? yellow;
	return {
		background,
		...desktopDetails(shell, hypr, fonts),
		surface: full ? (get("dark_background") ?? null) : null,
		fill: full ? (get("lighter_background") ?? null) : null,
		foreground,
		accent: get("accent") ?? blue,
		red: get("red", "color1") ?? "#cc3333",
		orange,
		yellow,
		green: get("green", "color2") ?? "#33aa55",
		cyan: get("cyan", "color6") ?? "#33aaaa",
		blue,
		magenta: get("magenta", "purple", "color5") ?? "#aa55aa",
		brown: get("brown") ?? mix(orange, "#000000", 0.5),
		muted: get("muted", "color8") ?? mix(foreground, background, 0.5),
	};
}
