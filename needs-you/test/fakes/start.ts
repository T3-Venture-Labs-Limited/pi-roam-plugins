// The fake Beeper for a throwaway Pi: `node test/fakes/start.ts <port> <state.json>`. Writes the starting state when the
// file isn't there, and prints what the Pi's environment needs to use these fakes instead of the real things.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FAKES } from "../../env.ts";
import { startFakeBeeper } from "./beeper.ts";
import { makeHome } from "./home.ts";
import { changeState, startingState, writeState } from "./state.ts";
import { startUploads } from "./uploads.ts";

const [port, file] = process.argv.slice(2);
if (port === undefined || file === undefined || !/^\d+$/.test(port)) {
	process.stderr.write("Usage: node test/fakes/start.ts <port> <state.json>\n");
	process.exit(2);
}
const state = resolve(file);
if (!existsSync(state)) writeState(state, startingState());
const beeper = await startFakeBeeper(state, Number(port));
const uploads = await startUploads();
changeState(state, (now) => {
	now.typefully.uploads = uploads.url;
});
const home = `${state}.home`;
if (!existsSync(home)) makeHome(home);
const program = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
process.stdout.write(
	[
		`${FAKES.beeper}=${beeper.url}`,
		`${FAKES.composio}=${program("./composio.mjs")}`,
		`${FAKES.fnox}=${program("./fnox.mjs")}`,
		`${FAKES.parallel}=${program("./look.mjs")}`,
		`${FAKES.treg}=${program("./look.mjs")}`,
		`${FAKES.home}=${home}`,
		`NEEDS_YOU_FAKE_STATE=${state}`,
		"",
	].join("\n"),
);
