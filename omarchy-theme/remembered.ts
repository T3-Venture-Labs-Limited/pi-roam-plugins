// The theme this browser drew last, kept on the device so the next page starts in it instead of Pi's own colours.

import { omarchyThemePlugin } from "./plugin.ts";
import type { PageTheme } from "./tokens.ts";

/** Where it is kept; `localStorage` is every plugin's, so the key is the plugin's own name. */
export const REMEMBERED = omarchyThemePlugin.id("remembered");

/** Keeps `theme` for the next page's start; `undefined` keeps nothing. */
export function remember(theme: PageTheme | undefined): void {
	try {
		if (theme === undefined) localStorage.removeItem(REMEMBERED);
		else localStorage.setItem(REMEMBERED, JSON.stringify(theme));
	} catch {
		// Storage refused: the next page starts in Pi's own colours until the palette answers.
	}
}

/** The head script: sets the kept colours on `<html>`. The storage is a trust boundary: only colours of Pi's names. */
export const HEAD_SCRIPT = `(() => {
	try {
		const kept = JSON.parse(localStorage.getItem(${JSON.stringify(REMEMBERED)}));
		if (kept === null || (kept.scheme !== "light" && kept.scheme !== "dark")) return;
		const root = document.documentElement;
		const applied = root[Symbol.for(${JSON.stringify(REMEMBERED)})] = new Map();
		for (const [name, value] of Object.entries(kept.tokens)) {
			if (/^--semantic-color-[a-z0-9-]+$/.test(name) && /^(#[0-9a-f]{6}|rgba\\([0-9., ]+\\))$/.test(value) && !root.style.getPropertyValue(name)) {
				root.style.setProperty(name, value);
				applied.set(name, value);
			}
		}
		root.dataset.colorScheme = kept.scheme;
	} catch {}
})();`;

// The head script runs before the page hold. Remove its temporary colours before taking the live snapshot.
const firstPaint = Symbol.for(REMEMBERED);
export function clearFirstPaint(root: HTMLElement & { [firstPaint]?: Map<string, string> }): boolean {
	const applied = root[firstPaint];
	if (!applied) return false;
	delete root[firstPaint];
	for (const [name, value] of applied) {
		if (root.style.getPropertyValue(name) === value && !root.style.getPropertyPriority(name))
			root.style.removeProperty(name);
	}
	return true;
}
