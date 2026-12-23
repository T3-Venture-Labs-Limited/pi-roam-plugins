// Every theme on this machine, and a few kept here, gives readable colours; odd status colours are replaced.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { contrast } from "../color.ts";
import { paletteOf } from "../omarchy.ts";
import { pageTheme } from "../tokens.ts";

const KEPT: Record<string, string> = {
	everforest: 'accent = "#7fbbb3"\nbackground = "#2d353b"\nforeground = "#d3c6aa"\nred = "#e67e80"\ngreen = "#a7c080"',
	white: 'accent = "#6e6e6e"\nbackground = "#ffffff"\nforeground = "#000000"\nred = "#2a2a2a"',
	"faint text": 'background = "#101010"\nforeground = "#444444"\naccent = "#222222"',
	"short names": 'bg = "#fff"\nfg = "#333"\ncolor4 = "#ffff00"',
};

function installed(): Record<string, string> {
	const found: Record<string, string> = {};
	for (const root of ["/usr/share/omarchy/themes", join(homedir(), ".config/omarchy/themes")]) {
		try {
			for (const name of readdirSync(root)) {
				try {
					found[name] = readFileSync(join(root, name, "colors.toml"), "utf8");
				} catch {
					// A theme without colours of its own.
				}
			}
		} catch {
			// No Omarchy here.
		}
	}
	return found;
}

describe("the page's colours", () => {
	for (const [name, text] of Object.entries({ ...installed(), ...KEPT })) {
		it(`read in ${name}`, () => {
			const colors = paletteOf(text);
			assert.ok(colors, "a palette");
			const { tokens } = pageTheme(colors);
			const of = (short: string) => tokens[`--semantic-color-${short}`]!;
			const least = (text: string, ground: string, min: number) => {
				const has = contrast(of(text), of(ground));
				assert.ok(has >= min - 0.01, `${text} ${of(text)} on ${ground} ${of(ground)}: ${has.toFixed(2)}`);
			};
			assert.equal(of("background-canvas"), colors.background);
			for (const ground of ["background-canvas", "background-surface", "background-fill-secondary"]) {
				for (const text of Object.keys(tokens).filter((key) => /-text-(?!on-)/.test(key)))
					least(text.replace("--semantic-color-", ""), ground, 4.5);
			}
			for (const kind of ["", "-information", "-positive", "-warning", "-negative", "-neutral"])
				for (const state of ["", "-hover", "-active"])
					least("text-on-primary-fill", `background-fill-primary${kind}${state}`, 4.5);
			for (const kind of ["-information", "-positive", "-warning", "-negative"])
				for (const state of ["", "-hover", "-active"])
					least(`text-on-secondary-fill${kind}`, `background-fill-secondary${kind}${state}`, 4.5);
			least("text-on-inverse-fill", "background-fill-inverse", 4.5);
			least("border-primary", "background-canvas", 3);
			least("focus-ring", "background-canvas", 3);
			for (const value of Object.values(tokens)) assert.match(value, /^(#[0-9a-f]{6}|rgba\([0-9., ]+\))$/);
		});
	}

	it("keep a status colour's meaning where the theme's is another hue", () => {
		const colors = paletteOf('background = "#121212"\nforeground = "#bebebe"\ngreen = "#ffc107"\nyellow = "#b91c1c"');
		const { tokens } = pageTheme(colors!);
		assert.notEqual(tokens["--semantic-color-text-positive"], "#ffc107");
		assert.notEqual(tokens["--semantic-color-border-warning"], "#b91c1c");
	});

	it("name only colours the design system has", () => {
		const css = readFileSync(
			new URL("../../node_modules/@earendil-works/design-tokens/dist/pi/tokens.css", import.meta.url),
			"utf8",
		);
		for (const name of Object.keys(pageTheme(paletteOf(KEPT.everforest!)!).tokens))
			assert.ok(css.includes(`${name}:`), name);
	});
});

it("reads no palette from a file without colours", () => {
	assert.equal(paletteOf("accent = 'red'\n# background = \"#000000\""), undefined);
});
