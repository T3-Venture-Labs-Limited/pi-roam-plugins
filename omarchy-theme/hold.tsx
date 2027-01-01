// Draws the page in the Omarchy theme for as long as the page lives: its colours on `<html>`, over Pi's own, and light
// or dark with them. Taken off again by the person's choice or with the plugin.

import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect, useMemo } from "react";
import { FollowOmarchy, OmarchyPalette } from "./contract.ts";
import { applyColours } from "./inline.ts";
import { clearFirstPaint, remember } from "./remembered.ts";
import { type PageTheme, pageTheme } from "./tokens.ts";

const COLORS = ["colors"] as const;

/** Whether this browser runs on the machine Pi does, as its address says. */
const HERE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(location.hostname);

/** Where the chrome keeps the person's own light or dark for the page's start. */
const CHROME_THEME = "pi.chrome.remembered-theme";

export function OmarchyThemeHold() {
	const [follow] = usePreference(FollowOmarchy);
	const hold = useHeld(OmarchyPalette, {}, COLORS);
	const colors = hold.kind === "ready" ? hold.held.data.colors : undefined;
	const wanted = follow === "everywhere" || (follow === "here" && HERE);
	const theme = useMemo(() => (colors ? pageTheme(colors) : undefined), [colors]);
	// Until the palette answers, what the head script drew stays.
	const known = !wanted || colors !== undefined;
	useLayoutEffect(() => {
		if (!known) return;
		if (clearFirstPaint(document.documentElement)) restoreScheme();
		const drawn = wanted ? theme : undefined;
		remember(drawn);
		if (drawn === undefined) return;
		return draw(drawn);
	}, [known, wanted, theme]);
	return null;
}

/** Puts `theme` on the page and keeps its light or dark there over the person's; answers what takes it off. */
function draw({ scheme, tokens }: PageTheme): () => void {
	const root = document.documentElement;
	const restore = applyColours(root.style, tokens);
	const bar = document.createElement("meta");
	bar.name = "theme-color";
	bar.content = tokens["--semantic-color-background-canvas"] ?? "";
	document.head.prepend(bar);
	// Written also where it is the same: what reads the colours itself (a terminal) looks again when it is written.
	root.dataset.colorScheme = scheme;
	const kept = new MutationObserver(() => {
		if (root.dataset.colorScheme !== scheme) root.dataset.colorScheme = scheme;
	});
	kept.observe(root, { attributes: true, attributeFilter: ["data-color-scheme"] });
	return () => {
		kept.disconnect();
		bar.remove();
		restore();
		restoreScheme();
	};
}

/** Give the person’s own light or dark back. */
function restoreScheme(): void {
	const root = document.documentElement;
	let own: string | null = null;
	try {
		own = localStorage.getItem(CHROME_THEME);
	} catch {
		// Use the system scheme when storage is unavailable.
	}
	if (own === "light" || own === "dark") root.dataset.colorScheme = own;
	else delete root.dataset.colorScheme;
}
