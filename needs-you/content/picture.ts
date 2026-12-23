// Draws a post's picture from the agent's design: HTML and CSS on the Company kit, by the headless browser that is on the
// laptop. The design comes from an agent, so the page it becomes can do nothing: no scripts, frames, forms or addresses.
// What could load is refused before the browser starts, the page's own policy forbids it again, and the browser finds no
// network at all.

import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { extname, join } from "node:path";
import { RunError, run } from "../places/run.ts";
import { KIT } from "./accounts.ts";
import { SIZES, type Size } from "./forms.ts";

const DRAW_MS = 45_000;
/** Typefully takes up to 5 MB. */
const BYTES_MAX = 5 * 1024 * 1024;
const DESIGN_MAX = 60_000;

/** A design that can't be drawn, in words for the agent. */
export class DesignError extends Error {}

const REFUSED = [
	[/<\s*(script|iframe|frame|object|embed|link|meta|base|form|portal|video|audio|source)\b/i, "that element"],
	[/\bon[a-z]+\s*=/i, "event handlers"],
	[/@import|javascript:|expression\s*\(/i, "imports and scripts"],
	[
		/\b(?:src|href|srcset|xlink:href|action|poster)\s*=\s*["']?\s*(?!\{\{logo-(?:black|white)\}\}|[#"'\s])/i,
		"addresses",
	],
	[/url\(\s*["']?\s*(?![#"'\s])/i, "url()"],
] as const;

/** Refuses a design that names anything to load or run. */
export function checkDesign(html: string, css: string): void {
	if (html.length + css.length > DESIGN_MAX)
		throw new DesignError("The design is too large: keep it under 60,000 letters");
	if (html.trim() === "") throw new DesignError("The design is empty");
	// A browser reads `&#x73;cript` and `java\nscript` as well: neither has a place in a card.
	const whole = `${html}\n${css}`.replaceAll("\\", "").replaceAll("\0", "");
	for (const [pattern, what] of REFUSED)
		if (pattern.test(whole))
			throw new DesignError(
				`The design can't use ${what}: only text, CSS, inline SVG, and the logos as src="{{logo-black}}" or src="{{logo-white}}"`,
			);
	if (/<\/style/i.test(css)) throw new DesignError("The CSS can't end its own style element");
}

const TYPES: Readonly<Record<string, string>> = { ".svg": "image/svg+xml", ".png": "image/png" };

async function logo(path: string): Promise<string> {
	return `data:${TYPES[extname(path)]};base64,${(await readFile(path)).toString("base64")}`;
}

/** The newest headless browser there is: Playwright's own, else the desktop's. */
async function browser(): Promise<string> {
	const folder = join(homedir(), ".cache", "ms-playwright");
	const found = (await readdir(folder).catch(() => []))
		.filter((name) => name.startsWith("chromium_headless_shell-"))
		.sort((a, b) => Number(b.split("-").at(-1)) - Number(a.split("-").at(-1)));
	return found[0] === undefined
		? "/usr/bin/chromium"
		: join(folder, found[0], "chrome-headless-shell-linux64", "chrome-headless-shell");
}

/** The whole page of a design. Fonts are the kit's own files; nothing else loads. */
async function pageOf(html: string, css: string, size: Size): Promise<string> {
	const [width, height] = SIZES[size];
	const kit = await readFile(KIT.styles(), "utf8").catch(() => "");
	let body = html;
	for (const [name, path] of Object.entries(KIT.logos))
		if (body.includes(`{{${name}}}`)) body = body.replaceAll(`{{${name}}}`, await logo(path()));
	const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src file: data:";
	return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<style>${kit}
html,body{width:${width}px;height:${height}px;overflow:hidden;background:#fff}
${css}</style></head><body>${body}</body></html>`;
}

/** Draws a design: the picture as PNG. */
export async function draw(
	{ html, css, size }: { readonly html: string; readonly css: string; readonly size: Size },
	signal: AbortSignal,
): Promise<Uint8Array> {
	checkDesign(html, css);
	const folder = await mkdtemp(join(tmpdir(), "content-picture-"));
	try {
		const file = join(folder, "card.html");
		const png = join(folder, "card.png");
		await writeFile(file, await pageOf(html, css, size));
		const [width, height] = SIZES[size];
		await run(
			await browser(),
			[
				"--headless",
				"--disable-gpu",
				"--hide-scrollbars",
				"--no-first-run",
				"--disable-crash-reporter",
				"--disable-extensions",
				// No name is found and no proxy is asked: there is no network for it.
				"--host-resolver-rules=MAP * ~NOTFOUND",
				"--proxy-server=127.0.0.1:9",
				`--user-data-dir=${join(folder, "profile")}`,
				`--window-size=${width},${height}`,
				"--force-device-scale-factor=1.25",
				"--virtual-time-budget=3000",
				`--screenshot=${png}`,
				`file://${file}`,
			],
			{
				signal,
				timeoutMs: DRAW_MS,
				cwd: folder,
				env: { PATH: "/usr/bin:/bin", HOME: folder, TMPDIR: folder, LANG: "C.UTF-8" },
			},
		);
		const drawn = await readFile(png).catch(() => undefined);
		if (drawn === undefined) throw new Error("The browser drew nothing");
		if (drawn.length > BYTES_MAX)
			throw new DesignError("The picture is over 5 MB: use fewer details or plain colours");
		return drawn;
	} catch (error) {
		if (error instanceof RunError) throw new Error(`The picture could not be drawn: ${error.message}`);
		throw error;
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
	}
}
