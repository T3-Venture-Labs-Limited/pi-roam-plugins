import { oneOf } from "@earendil-works/pi-roam/v1";
import { applyColours } from "./inline.ts";
import { omarchyThemePlugin } from "./plugin.ts";

// Consume Omarchy's *resolved* settings, including light/dark variants and overlays.
// No theme scripts, URLs, font files, arbitrary CSS or user config leave this machine.
export function desktopDetails(shell: string, hypr: string, fonts: string) {
	const section = shell.split(/^\s*\[font\]\s*(?:#.*)?$/m)[1]?.split(/^\s*\[/m)[0];
	const ui = section?.match(/^\s*family\s*=\s*["']([a-z0-9][a-z0-9 .+-]{0,99})["']\s*(?:#.*)?$/im)?.[1];
	const mono = fonts.match(
		/<string>ghostty<\/string>[^\n]*?<string>Omarchy theme ([a-z0-9][a-z0-9 .+-]{0,99})<\/string>/i,
	)?.[1];
	// Read only a literal integer in the generated decoration table. Never evaluate Lua.
	const decoration = hypr.match(/(?:\["decoration"\]|\bdecoration)\s*=\s*\{([^}]*)/)?.[1];
	const rounding = decoration?.match(/(?:\["rounding"\]|\brounding)\s*=\s*([0-9]|[1-3][0-9]|40)\s*(?:,|$)/)?.[1];
	return { ui: ui ?? null, mono: mono ?? null, rounding: rounding ?? null };
}

export function finishTokens({ ui, mono, rounding }: ReturnType<typeof desktopDetails>) {
	const tokens: Record<string, string> = {};
	if (ui)
		tokens["--semantic-font-family-ui"] = `"Omarchy theme ${ui}", "${ui}", var(--primitive-font-family-sans-serif)`;
	if (mono)
		tokens["--semantic-font-family-code"] = `"Omarchy theme ${mono}", "${mono}", var(--primitive-font-family-mono)`;
	if (rounding !== null) {
		const radius = Math.min(Number(rounding), 16);
		for (const [size, scale] of Object.entries({ small: 0.25, medium: 0.5, large: 1 })) {
			tokens[`--semantic-dimension-radius-${size}`] = `${Math.round(radius * scale)}px`;
		}
	}
	return tokens;
}

export function applyDetails(style: CSSStyleDeclaration, details: ReturnType<typeof desktopDetails>) {
	return applyColours(style, finishTokens(details));
}

export type Finish = "full" | "palette";
export const FinishOmarchy = omarchyThemePlugin.preference<Finish>("finish", {
	version: 1,
	schema: oneOf("full", "palette"),
	default: "palette",
});
