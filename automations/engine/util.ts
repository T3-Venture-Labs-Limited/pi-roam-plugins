// Small helpers of the triggers engine (ohmydsh's packages/triggers 0.1.2, MIT): name globs, errors' texts, headers, a
// desktop notification.

import { spawn } from "node:child_process";

/** Glob on a file NAME: `*`, `?`, `[abc]`, `{a,b}`. Everything else is literal. */
export function globToRegExp(glob: string): RegExp {
	let out = "";
	let depth = 0;
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i] as string;
		if (c === "*") out += "[^/]*";
		else if (c === "?") out += "[^/]";
		else if (c === "{") {
			depth++;
			out += "(?:";
		} else if (c === "}" && depth > 0) {
			depth--;
			out += ")";
		} else if (c === "," && depth > 0) out += "|";
		else if (c === "[") {
			const end = glob.indexOf("]", i + 1);
			if (end === -1) out += "\\[";
			else {
				const body = glob.slice(i + 1, end).replace(/\\/g, "\\\\");
				out += `[${body.startsWith("!") ? `^${body.slice(1)}` : body}]`;
				i = end;
			}
		} else out += c.replace(/[.+^$()|\\/\]]/g, "\\$&");
	}
	while (depth-- > 0) out += ")";
	return new RegExp(`^${out}$`);
}

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** First header value (node lowercases names). */
export function header(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
	const v = headers[name.toLowerCase()];
	return Array.isArray(v) ? v[0] : v;
}

/** How long the notifier's command may take. */
const NOTIFY_MS = 10_000;

/**
 * Best-effort desktop notification on the server's machine (Linux `notify-send`, macOS `osascript`): a failed run
 * otherwise shows only in its log. Never throws; does nothing on a host without a desktop or the command.
 */
export function desktopNotify(): (title: string, body: string) => void {
	let broken = false;
	return (title, body) => {
		const command = broken ? undefined : notifyCommand(process.platform, title.slice(0, 120), body.slice(0, 400));
		if (command === undefined) return;
		try {
			const child = spawn(command[0], command[1], { stdio: "ignore", timeout: NOTIFY_MS });
			child.on("error", () => {
				broken = true;
			});
			child.unref();
		} catch {
			broken = true;
		}
	};
}

/** The command that shows `title` and `body` on `platform`; `undefined` where there is none. */
export function notifyCommand(
	platform: NodeJS.Platform,
	title: string,
	body: string,
): readonly [string, string[]] | undefined {
	switch (platform) {
		case "darwin":
			return [
				"osascript",
				["-e", `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`],
			];
		case "linux":
			return ["notify-send", ["--app-name=Pi Automations", "--", title, body]];
		default:
			return undefined;
	}
}
