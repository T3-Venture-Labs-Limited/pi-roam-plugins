// A made-up vault for a throwaway Pi: `node test/start-vault.ts <folder> [<last day>]`. Prints what the Pi's environment needs to
// use it instead of his; without them the plugin would read his real notes.

import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FAKES } from "../env.ts";
import { makeVault, manyDays } from "./fakes.ts";

const [folder, last = "2026-12-21"] = process.argv.slice(2);
if (folder === undefined) {
	process.stderr.write("Usage: node test/start-vault.ts <folder> [<last day>]\n");
	process.exit(2);
}
const vault = resolve(folder);
await makeVault(vault, manyDays(last));
const clock = join(vault, "clock.json");
await writeFile(clock, "{}");
process.stdout.write(
	`${[`${FAKES.vault}=${vault}`, `${FAKES.clock}=${clock}`, `${FAKES.look}=1000`, `${FAKES.notify}=/bin/true`].join(
		"\n",
	)}\n`,
);
