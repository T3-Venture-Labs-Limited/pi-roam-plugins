// Pi's page colours from an Omarchy palette: a value for each of the design system's colour names
// (`--semantic-color-…`), by the part each plays there. Names left out keep Pi's own: the logo, what lies over a picture,
// and the names that point at one given here.

import { alpha, contrast, hueOf, mix, readable } from "./color.ts";
import type { Colors } from "./contract.ts";

/** A page's colours: whether they are light or dark, and each colour by its name in the page's styles. */
export type PageTheme = { readonly scheme: "light" | "dark"; readonly tokens: Readonly<Record<string, string>> };

const BLACK = "#000000";
const WHITE = "#ffffff";

/** Contrast for text, and for what only has to be seen (a border, a ring). */
const TEXT = 4.5;
const SEEN = 3;

/**
 * A status colour: the palette's where its hue says what the status does, else a plain one. Some themes ship a red
 * "yellow", an amber "green" or greys.
 */
function status(color: string, from: number, to: number, plain: string): string {
	const { hue, saturation } = hueOf(color);
	const inside = from > to ? hue >= from || hue <= to : hue >= from && hue <= to;
	return inside && saturation >= 0.15 ? color : plain;
}

/** The page's colours for `colors`. */
export function pageTheme(colors: Colors): PageTheme {
	const { background: canvas, foreground, accent } = colors;
	// By the background itself: a palette's word for its mode can be missing or wrong.
	const dark = contrast(canvas, WHITE) >= contrast(canvas, BLACK);
	const far = dark ? WHITE : BLACK;
	const near = dark ? BLACK : WHITE;
	const tokens: Record<string, string> = {};
	const set = (name: string, value: string) => {
		tokens[`--semantic-color-${name}`] = value;
	};
	/** `set` for a colour and its hover and pressed looks. */
	const states = (name: string, rest: string, hover: string, active: string) => {
		set(name, rest);
		set(`${name}-hover`, hover);
		set(`${name}-active`, active);
	};

	// Grounds. The surface lies a little under the canvas in the dark, as Pi's own does, and a little into the text's
	// colour in the light.
	const ink = readable(foreground, [canvas], 7, far);
	const tint = (amount: number) => mix(canvas, ink, amount);
	const usable = (color: string | null, fallback: string) =>
		color && contrast(color, ink) >= 7 && contrast(color, canvas) <= 1.5 ? color : fallback;
	const surface = usable(colors.surface, dark ? mix(canvas, near, 0.2) : tint(0.03));
	const fill = usable(colors.fill, tint(0.08));
	const fillHover = tint(0.12);
	const grounds = [canvas, surface, fill, fillHover];
	set("background-canvas", canvas);
	set("background-surface", surface);
	set("background-skeleton", tint(0.14));
	set("background-activity", alpha(ink, 0.05));
	states("background-fill-secondary", fill, fillHover, tint(0.17));

	// Text and lines.
	const text = readable(ink, grounds, 7, far);
	const secondary = readable(mix(ink, canvas, 0.28), grounds, TEXT, far);
	set("text-primary", text);
	set("text-secondary", secondary);
	set("text-on-secondary-fill", readable(secondary, [tint(0.17)], TEXT, far));
	const line = readable(mix(canvas, ink, 0.4), [canvas, surface], SEEN, far);
	set("border-primary", line);
	set("border-secondary", tint(0.18));
	set("border-edge", alpha(ink, dark ? 0.13 : 0.11));
	set("background-switch", line);
	set("background-switch-knob", contrast(line, BLACK) >= contrast(line, WHITE) ? BLACK : WHITE);
	for (const name of ["background-fill-ghost-neutral", "background-fill-ghost"]) {
		set(`${name}-hover`, alpha(ink, 0.08));
		set(`${name}-active`, alpha(ink, 0.14));
	}
	states("background-fill-inverse", text, mix(text, canvas, 0.1), mix(text, canvas, 0.2));
	set("text-on-inverse-fill", readable(canvas, [text, mix(text, canvas, 0.2)], TEXT, near));

	// Filled buttons share one text colour, so it is chosen for the accent and every other fill is made to fit it.
	const onFill = contrast(accent, BLACK) >= contrast(accent, WHITE) ? mix(dark ? canvas : ink, BLACK, 0.6) : WHITE;
	const away = onFill === WHITE ? BLACK : WHITE;
	set("text-on-primary-fill", onFill);
	set("icon-on-selected-fill", onFill);
	const filled = (name: string, color: string) => {
		const rest = readable(color, [onFill], TEXT, away);
		states(name, rest, mix(rest, away, 0.1), mix(rest, away, 0.2));
	};
	filled("background-fill-primary", accent);
	filled("background-fill-selected", accent);
	filled("background-fill-primary-neutral", mix(canvas, ink, 0.5));

	const red = status(colors.red, 325, 25, "#d9484c");
	const green = status(colors.green, 72, 178, "#3f9a6b");
	const yellow = status(colors.yellow, 28, 70, "#c08a1e");
	const legible = (color: string) => readable(color, grounds, TEXT, far);
	const seen = (color: string) => readable(color, [canvas, surface], SEEN, far);
	for (const [name, color] of [
		["information", accent],
		["positive", green],
		["warning", yellow],
		["negative", red],
	] as const) {
		filled(`background-fill-primary-${name}`, color);
		const soft = [0.16, 0.21, 0.27].map((amount) => mix(canvas, color, amount)) as [string, string, string];
		states(`background-fill-secondary-${name}`, ...soft);
		set(`text-on-secondary-fill-${name}`, readable(color, soft, TEXT, far));
		set(`background-fill-ghost-${name}-hover`, alpha(color, 0.1));
		set(`background-fill-ghost-${name}-active`, alpha(color, 0.17));
		set(`border-${name}`, seen(color));
		set(`text-${name}`, legible(color));
	}
	set("text-link", legible(accent));
	set("focus-ring", seen(accent));
	set("focus-ring-negative", seen(red));
	set("focus-ring-positive", seen(green));
	set("focus-ring-warning", seen(yellow));
	set("focus-halo", alpha(accent, dark ? 0.5 : 0.35));
	set("focus-halo-negative", alpha(red, dark ? 0.5 : 0.35));

	// Code, people's names, charts: the palette's own colours, as a terminal or an editor in the theme shows them.
	set("text-code", text);
	set("text-code-comment", secondary);
	set("text-code-punctuation", secondary);
	set("text-code-function", legible(colors.blue));
	set("text-code-keyword", legible(colors.magenta));
	set("text-code-number", legible(colors.orange));
	set("text-code-string", legible(colors.green));
	set("text-code-type", legible(colors.yellow));
	set("text-code-variable", legible(colors.cyan));
	[colors.blue, colors.red, colors.green, colors.magenta, colors.cyan, colors.yellow].forEach((color, index) => {
		set(`text-message-sender-${index + 1}`, legible(color));
	});
	const { blue, orange, cyan, magenta, brown, muted } = colors;
	const charts = [blue, orange, colors.red, cyan, colors.green, colors.yellow, magenta];
	[...charts, mix(colors.red, ink, 0.4), brown, muted].forEach((color, index) => {
		set(`background-fill-data-viz-${(index + 1) * 100}`, readable(color, [canvas], 1.8, far));
	});
	return { scheme: dark ? "dark" : "light", tokens };
}
