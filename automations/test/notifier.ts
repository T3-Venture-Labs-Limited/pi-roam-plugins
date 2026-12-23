// A stand-in for the desktop's `notify-send`, first in the PATH of every test that imports `world.ts`: a test's failed
// run writes here, never on the screen of whoever runs the tests.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = mkdtempSync(join(tmpdir(), "automations-notifier-"));
const said = join(folder, "said");
for (const command of ["notify-send", "osascript"]) {
	writeFileSync(join(folder, command), `#!/bin/sh\nprintf '%s|' "$@" >> '${said}'\necho >> '${said}'\n`);
	chmodSync(join(folder, command), 0o755);
}
process.env.PATH = `${folder}:${process.env.PATH ?? ""}`;
process.on("exit", () => rmSync(folder, { recursive: true, force: true }));

/** The notifications shown so far, each its command's arguments. */
export function notified(): string[] {
	return existsSync(said) ? readFileSync(said, "utf8").split("\n").filter(Boolean) : [];
}
