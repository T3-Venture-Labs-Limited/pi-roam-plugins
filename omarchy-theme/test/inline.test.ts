import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { it } from "node:test";
import { applyColours } from "../inline.ts";
import { clearFirstPaint, HEAD_SCRIPT, REMEMBERED } from "../remembered.ts";

const { JSDOM } = createRequire(import.meta.url)("jsdom");

it("hands first paint to the live theme and restores only the inline colours it still owns", () => {
	const { window } = new JSDOM("", { url: "https://example.org", runScripts: "outside-only" });
	const root: HTMLElement = window.document.documentElement;
	const { style } = root;
	const text = "--semantic-color-text-primary";
	const link = "--semantic-color-text-link";
	const canvas = "--semantic-color-background-canvas";
	const other = "--semantic-color-unrelated";
	style.setProperty(text, "red", "important");
	style.setProperty(other, "blue");
	const tokens = { [text]: "#eeeeee", [link]: "#bbbbbb", [canvas]: "#222222" };
	window.localStorage.setItem(REMEMBERED, JSON.stringify({ scheme: "dark", tokens }));
	window.eval(HEAD_SCRIPT);
	assert.equal(style.getPropertyValue(canvas), tokens[canvas]);
	assert.ok(clearFirstPaint(root));
	assert.equal(clearFirstPaint(root), false);
	const restore = applyColours(style, tokens);
	assert.equal(style.getPropertyValue(text), tokens[text]);
	style.setProperty(link, "green");
	restore();
	assert.equal(style.getPropertyValue(text), "red");
	assert.equal(style.getPropertyPriority(text), "important");
	assert.equal(style.getPropertyValue(link), "green");
	assert.equal(style.getPropertyValue(other), "blue");
	assert.equal(style.getPropertyValue(canvas), "");
	window.close();
});
