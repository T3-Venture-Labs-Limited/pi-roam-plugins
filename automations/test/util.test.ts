// The desktop notification of a failed run: its command by platform, with text no option or script can hide in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { desktopNotify, notifyCommand } from "../engine/util.ts";
import { until } from "./helpers.ts";
import { notified } from "./notifier.ts";

it("shows a title and a body by the platform's own command", () => {
	assert.deepEqual(notifyCommand("linux", "--help", "-x"), [
		"notify-send",
		["--app-name=Pi Automations", "--", "--help", "-x"],
	]);
	assert.deepEqual(notifyCommand("darwin", 'a "b"', "c\\"), [
		"osascript",
		["-e", 'display notification "c\\\\" with title "a \\"b\\""'],
	]);
	assert.equal(notifyCommand("win32", "a", "b"), undefined);
});

it("runs it, cut to size, and does nothing without the command", async () => {
	desktopNotify()("t".repeat(200), "b".repeat(500));
	await until(() => notified().length === 1);
	assert.ok(notified()[0]!.endsWith(`|${"t".repeat(120)}|${"b".repeat(400)}|`));
	const path = process.env.PATH;
	process.env.PATH = "/nowhere";
	try {
		const notify = desktopNotify();
		notify("a", "b");
		await new Promise((resolve) => setTimeout(resolve, 100));
		notify("a", "b");
	} finally {
		process.env.PATH = path;
	}
	assert.equal(notified().length, 1);
});
