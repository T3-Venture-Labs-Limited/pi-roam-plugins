// Draws the page in the Omarchy theme for as long as the page lives: its colours on `<html>`, over Pi's own, and light
// or dark with them. Taken off again by the person's choice or with the plugin.

import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect, useMemo } from "react";
import { applyDetails, FinishOmarchy } from "./appearance.ts";
import { FollowOmarchy, OmarchyPalette } from "./contract.ts";
import { remember } from "./remembered.ts";
import { type PageTheme, pageTheme } from "./tokens.ts";

const COLORS = ["colors"] as const;

/** Whether this browser runs on the machine Pi does, as its address says. */
const HERE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(location.hostname);

/** Where the chrome keeps the person's own light or dark for the page's start. */
const CHROME_THEME = "pi.chrome.remembered-theme";

export function OmarchyThemeHold() {
	const [finish] = usePreference(FinishOmarchy);
	const [follow] = usePreference(FollowOmarchy);
	const hold = useHeld(OmarchyPalette, { finish }, COLORS);
	const colors = hold.kind === "ready" ? hold.held.data.colors : undefined;
	const wanted = follow === "everywhere" || (follow === "here" && HERE);
	const theme = useMemo(() => (colors ? pageTheme(colors) : undefined), [colors]);
	useLayoutEffect(() => {
		if (wanted && colors && finish === "full") return applyDetails(document.documentElement.style, colors);
	}, [colors, wanted, finish]);
	// Until the palette answers, what the head script drew stays.
	const known = !wanted || colors !== undefined;
	useLayoutEffect(() => {
		if (!known) return;
		const drawn = wanted ? theme : undefined;
		remember(drawn);
		if (drawn === undefined) return undraw();
		return draw(drawn);
	}, [known, wanted, theme]);
	return null;
}

/** Puts `theme` on the page and keeps its light or dark there over the person's; answers what takes it off. */
function draw({ scheme, tokens }: PageTheme): () => void {
	const root = document.documentElement;
	for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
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
		undraw();
	};
}

/** Takes every colour of ours off the page and gives the person's own light or dark back. */
function undraw(): void {
	const root = document.documentElement;
	for (const name of [...root.style]) if (name.startsWith("--semantic-color-")) root.style.removeProperty(name);
	const own = localStorage.getItem(CHROME_THEME);
	if (own === "light" || own === "dark") root.dataset.colorScheme = own;
	else delete root.dataset.colorScheme;
}
