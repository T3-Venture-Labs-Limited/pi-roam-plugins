// A notification on this computer's desktop. One that can't be shown is no trouble of his: the mark in the sidebar says
// the same.

import { execFile } from "node:child_process";
import { notifyPath } from "./env.ts";

const SHOW_MS = 10_000;

/** Shows `title` with `body`; never fails. */
export function notify(title: string, body: string): Promise<void> {
	return new Promise((resolve) => {
		execFile(
			notifyPath(),
			["--app-name=Journal", "--icon=accessories-text-editor", "--", title, body],
			{ timeout: SHOW_MS },
			() => resolve(),
		);
	});
}
