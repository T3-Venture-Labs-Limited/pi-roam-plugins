import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { desktopDetails, FinishOmarchy, finishTokens } from "../appearance.ts";
import type { Colors } from "../contract.ts";
import { paletteOf } from "../omarchy.ts";
import { pageTheme } from "../tokens.ts";
import { followOmarchy } from "../watch.ts";

const palette = 'background = "#202020"\nforeground = "#fff"\ndark_background = "#181818"\nlighter_background = "#fff"';

it("reads resolved settings only in Full, without sending the files to the page", async (t) => {
	const folder = await mkdtemp(join(tmpdir(), "omarchy-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const theme = join(folder, "theme");
	await mkdir(join(theme, "unpacked"), { recursive: true });
	await writeFile(join(theme, "colors.toml"), palette);
	await writeFile(join(theme, "shell.toml"), '[font]\nfamily = "Bound Sans"\n[bar]\nfamily = "Other"');
	await writeFile(join(theme, "hyprland.lua"), 'hl.config({ ["decoration"] = { ["rounding"] = 12 } })');
	await writeFile(
		join(theme, "unpacked/fontconfig.conf"),
		'<string>ghostty</string></test><edit name="family"><string>Omarchy theme Space Mono</string></edit>',
	);
	const read = (full: boolean) =>
		new Promise<Colors | undefined>((resolve) => {
			const stop = followOmarchy(
				folder,
				(colors) => {
					stop();
					resolve(colors);
				},
				full,
			);
		});
	assert.equal(FinishOmarchy.default, "palette");
	assert.deepEqual(await read(false), paletteOf(palette));
	const colors = await read(true);
	assert.ok(colors);
	assert.equal(colors.ui, "Bound Sans");
	assert.equal(colors.mono, "Space Mono");
	assert.equal(finishTokens(colors)["--semantic-dimension-radius-medium"], "6px");
	const { tokens } = pageTheme(colors);
	assert.equal(tokens["--semantic-color-background-surface"], "#181818");
	assert.notEqual(tokens["--semantic-color-background-fill-secondary"], "#ffffff");
});

it("ignores unsafe or missing details but respects square corners", () => {
	assert.deepEqual(
		finishTokens(desktopDetails('[font]\nfamily = "bad;url(x)"', "decoration = { rounding = 99 }", "")),
		{},
	);
	assert.equal(
		finishTokens(desktopDetails("", "decoration = { rounding = 0 }", ""))["--semantic-dimension-radius-large"],
		"0px",
	);
	assert.deepEqual(finishTokens(paletteOf(palette, true)!), {});
});
