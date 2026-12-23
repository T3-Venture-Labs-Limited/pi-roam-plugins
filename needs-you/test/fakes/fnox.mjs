#!/usr/bin/env node
// A fnox that gives the fake Beeper's key from the state file named by NEEDS_YOU_FAKE_STATE, and nothing else.

import { changeState } from "./state.ts";

const file = process.env.NEEDS_YOU_FAKE_STATE;
if (!file) {
	process.stderr.write("NEEDS_YOU_FAKE_STATE is not set\n");
	process.exit(2);
}

const argv = process.argv.slice(2);
const wanted = ["get", "BEEPER_ACCESS_TOKEN"];
const allowed = argv.length === wanted.length && argv.every((arg, index) => arg === wanted[index]);
const call = { program: "fnox", what: argv.join(" "), args: argv };
const token = changeState(file, (state) => {
	state.calls.push(call);
	if (!allowed) state.refused.push(call);
	return state.fnox.token;
});
if (allowed) process.stdout.write(token ? `${token}\n` : "");
else process.exitCode = 1;
