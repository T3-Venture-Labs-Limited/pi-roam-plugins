// The store on the real `fnox` and a config of the tests' own: what is saved can be read by both, nothing else in the
// config ever changes, and whatever goes wrong the config is whole.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, readdir, readFile, rm, stat, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";
import { configPath, wrongWith } from "../fnox-config.ts";
import { FnoxStore, type FnoxStoreOptions } from "../fnox-store.ts";
import { inEnvironment, type Scratch, scratch } from "./scratch.ts";

let s: Scratch;
let restore: () => void;
beforeEach(async () => {
	s = await scratch();
	restore = inEnvironment(s.env);
});
afterEach(async () => {
	restore();
	await s.close();
});

const store = (more: Partial<FnoxStoreOptions> = {}) => new FnoxStore({ folder: s.folder, config: s.config, ...more });
const save = (name: string, value: string, description = "", replace = false) => ({
	name,
	value,
	description,
	replace,
});
const code = (wanted: string) => (error: unknown) => (error as { code?: string }).code === `superdao.secrets.${wanted}`;

/** The config's lines but those of the profile and `name`s given. */
const others = (text: string) => text.split("\n[profiles.pi-roam]")[0]!.trimEnd();

it("finds the config as fnox does", () => {
	assert.equal(configPath({ FNOX_CONFIG_DIR: "/a", XDG_CONFIG_HOME: "/b", HOME: "/c" }), "/a/config.toml");
	assert.equal(configPath({ XDG_CONFIG_HOME: "/b", HOME: "/c" }), "/b/fnox/config.toml");
	assert.equal(configPath({ HOME: "/c" }), "/c/.config/fnox/config.toml");
	assert.equal(configPath(), s.config);
});

it("saves what a terminal reads, and lists what a terminal saved", async () => {
	const secrets = store();
	assert.deepEqual(await secrets.list(), [], "no profile yet, and the shared secrets aren't shown");
	assert.equal(await secrets.save(save("DEMO_KEY", " hunter2-demo\n", "for the demo")), "saved");
	assert.equal(await s.fnox(["--no-defaults", "get", "DEMO_KEY"]), "hunter2-demo\n");
	await s.fnox(["set", "-g", "OTHER_KEY"], "from a terminal");
	assert.deepEqual(await secrets.list(), [
		{ name: "DEMO_KEY", description: "for the demo" },
		{ name: "OTHER_KEY", description: "" },
	]);
	assert.equal(await secrets.read("OTHER_KEY"), "from a terminal");
	assert.doesNotMatch(await s.text(), /hunter2|from a terminal/, "only ciphertext in the file");
});

it("keeps line breaks inside a value, and signs a shell would read", async () => {
	const secrets = store();
	const pem = "-----BEGIN KEY-----\nabc $HOME `id` \"q\" 'q'\n\n-----END KEY-----";
	await secrets.save(save("PEM", `\n${pem}\n\n`, '-starts with a dash, "quotes"\nand a line'));
	assert.equal(await secrets.read("PEM"), pem);
	assert.deepEqual(await secrets.list(), [{ name: "PEM", description: '-starts with a dash, "quotes"\nand a line' }]);
});

it("changes nothing else: the link, the permissions, the comments, the other secrets", async () => {
	const before = await s.text();
	await chmod(s.target, 0o640);
	const secrets = store();
	await secrets.save(save("A", "one"));
	await secrets.save(save("A", "two", "", true));
	await secrets.describe("A", "what for");
	assert.equal(await secrets.read("A"), "two");
	assert.ok((await lstat(s.config)).isSymbolicLink());
	assert.equal((await stat(s.target)).mode & 0o777, 0o640);
	assert.equal(others(await s.text()), before.trimEnd());
	await secrets.remove("A");
	assert.deepEqual(await secrets.list(), []);
	assert.equal(others(await s.text()), before.trimEnd());
	assert.doesNotMatch(await s.fnox(["list"]), /\bA\b/);
	assert.deepEqual(await readdir(s.folder), [], "no copy left behind");
	assert.deepEqual(await readdir(join(s.base, "dotfiles")), ["config.toml"], "nothing left beside it");
});

it("doesn't overwrite unless asked to, and says when a secret is gone", async () => {
	const secrets = store();
	await secrets.save(save("A", "one", "first"));
	const before = await s.text();
	assert.equal(await secrets.save(save("A", "two", "second")), "exists");
	assert.equal(await s.text(), before);
	assert.equal(await secrets.save(save("A", "two", "second", true)), "saved");
	assert.equal(await secrets.read("A"), "two");
	await assert.rejects(secrets.read("NOPE"), code("gone"));
	await assert.rejects(secrets.describe("NOPE", "x"), code("gone"));
	await assert.rejects(secrets.remove("NOPE"), code("gone"));
});

it("keeps all of many saves at once", async () => {
	const secrets = store();
	const names = Array.from({ length: 6 }, (_, at) => `AT_ONCE_${at}`);
	await Promise.all(names.map((name) => secrets.save(save(name, `value of ${name}`))));
	assert.deepEqual(
		(await secrets.list()).map(({ name }) => name),
		names,
	);
	for (const name of names) assert.equal(await secrets.read(name), `value of ${name}`);
});

it("keeps what a terminal saved in between, and gives up when that never ends", async () => {
	let once = true;
	const between = store({
		beforeSwap: async () => {
			if (once) await s.fnox(["set", "-g", "FROM_TERMINAL"], "terminal");
			once = false;
		},
	});
	assert.equal(await between.save(save("FROM_PI", "pi")), "saved");
	assert.equal(await between.read("FROM_TERMINAL"), "terminal");
	assert.equal(await between.read("FROM_PI"), "pi");
	let at = 0;
	const always = store({ beforeSwap: async () => void (await s.fnox(["set", "-g", `T${at++}`], "x")) });
	await assert.rejects(always.save(save("NEVER", "x")), code("busy"));
	const names = (await store().list()).map(({ name }) => name);
	assert.deepEqual(names, ["FROM_PI", "FROM_TERMINAL", "T0", "T1", "T2"]);
	assert.deepEqual(await readdir(join(s.base, "dotfiles")), ["config.toml"]);
});

it("leaves the old config whole when it is cut off right before the swap", async () => {
	const before = await s.text();
	const secrets = store({
		beforeSwap: async () => {
			assert.equal(await s.text(), before, "nothing was written to the real file until now");
			throw new Error("cut off");
		},
	});
	await assert.rejects(secrets.save(save("A", "one")), /cut off/);
	assert.equal(await s.text(), before);
	assert.deepEqual(await readdir(s.folder), []);
});

it("leaves a whole config whenever the process is killed", async () => {
	const before = others(await s.text());
	const loop = fileURLToPath(new URL("kill-loop.ts", import.meta.url));
	for (let round = 0; round < 25; round++) {
		const child = spawn(process.execPath, [...process.execArgv, loop, s.config, s.folder], {
			stdio: ["ignore", "pipe", "inherit"],
			env: { ...process.env, NODE_TEST_CONTEXT: "" },
		});
		await new Promise((going) => child.stdout.once("data", going));
		await new Promise((done) => setTimeout(done, 3 + ((round * 7) % 40)));
		child.kill("SIGKILL");
		await new Promise((done) => child.once("close", done));
		const text = await s.text();
		assert.equal(others(text), before, `round ${round}`);
		parse(text);
	}
	assert.match(await store().read("KILLED"), /^value \d+$/);
});

it("says that the keyring is locked when fnox can't reach it", async () => {
	const text = await s.text();
	const kept = '[providers.ring]\ntype = "keychain"\nservice = "secrets-test"\n\n[secrets]';
	await writeFile(
		s.target,
		`${text.replace("[secrets]", kept)}\n[profiles.pi-roam.secrets]\nA = { provider = "ring", value = "a" }\n`,
	);
	const noBus = inEnvironment({ DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent", XDG_RUNTIME_DIR: s.base });
	try {
		await assert.rejects(store().read("A"), code("locked"));
	} finally {
		noBus();
	}
});

it("never shows readers a cut-off file while it saves", async () => {
	const secrets = store();
	const size = (await stat(s.target)).size;
	let going = true;
	let smallest = size;
	const watching = (async () => {
		while (going) smallest = Math.min(smallest, (await stat(s.config)).size);
	})();
	for (let at = 0; at < 15; at++) await secrets.save(save("A", `value ${at}`, "", true));
	going = false;
	await watching;
	assert.equal(smallest, size);
});

it("refuses a copy that lost something, kept the old value or holds plain text", () => {
	const entry = (value: string, more = "") => `A = { provider = "age", value = "${value}"${more} }\n`;
	const config = (secrets: string, rest = "") => parse(`${rest}[profiles.pi-roam.secrets]\n${secrets}`);
	const other = '[profiles.other.secrets]\nB = { provider = "age", value = "b" }\n';
	const meant = { kind: "save", name: "A", value: "plain", description: "" } as const;
	assert.equal(wrongWith(parse(other), config(entry("new"), other), meant), undefined, "a new profile");
	assert.equal(wrongWith(config(entry("old"), other), config(entry("new"), other), meant), undefined);
	assert.equal(wrongWith(config(entry("old"), other), config(entry("new")), meant), "not-saved", "a profile lost");
	assert.equal(wrongWith(config(entry("old")), config(entry("old")), meant), "not-saved", "the old value kept");
	assert.equal(wrongWith(parse(other), config('A = { default = "plain" }\n', other), meant), "not-encrypted");
	assert.equal(wrongWith(parse(other), config('A = "plain"\n', other), meant), "not-encrypted");
	assert.equal(wrongWith(parse(other), config(entry("plain"), other), meant), "not-encrypted");
	const words = { kind: "describe", name: "A", description: "x" } as const;
	assert.equal(wrongWith(config(entry("old")), config(entry("old", ', description = "x"')), words), undefined);
	assert.equal(wrongWith(config(entry("old")), config(entry("new", ', description = "x"')), words), "not-saved");
	assert.equal(wrongWith(config(entry("old")), config(entry("old")), { kind: "remove", name: "A" }), "not-saved");
});

it("saves nothing when fnox has nothing to encrypt with", async () => {
	for (const text of ["[secrets]\nX = { default = 'x' }\n", '[providers.plain]\ntype = "plain"\n']) {
		await writeFile(s.target, text);
		await assert.rejects(store().save(save("A", "never-in-plain")), /secrets: /);
		assert.equal(await s.text(), text);
	}
});

it("waits for a file that is being written, and never shows it as empty", async () => {
	const secrets = store();
	await secrets.save(save("A", "one"));
	const whole = await s.text();
	for (const cut of [0, 4096]) {
		await truncate(s.target, cut);
		const reading = secrets.list();
		setTimeout(() => void writeFile(s.target, whole), 200);
		assert.deepEqual(await reading, [{ name: "A", description: "" }]);
	}
	await truncate(s.target, 4096);
	await assert.rejects(secrets.list(), code("unreadable"));
	await assert.rejects(secrets.save(save("B", "two")), code("unreadable"));
	assert.equal((await stat(s.target)).size, 4096, "a cut-off file isn't built on");
});

it("reads the global config also where the server's folder has a fnox.toml", async () => {
	await store().save(save("DEMO_KEY", "the right one"));
	const project = join(s.base, "project");
	await mkdir(project);
	await writeFile(join(project, "fnox.toml"), '[profiles.pi-roam.secrets]\nDEMO_KEY = { default = "wrong" }\n');
	const cwd = process.cwd();
	process.chdir(project);
	try {
		const secrets = store();
		assert.equal(await secrets.read("DEMO_KEY"), "the right one");
		await secrets.save(save("SECOND", "x"));
		assert.match(await readFile(join(project, "fnox.toml"), "utf8"), /^.*\n.*wrong.*\n$/);
	} finally {
		process.chdir(cwd);
	}
});

it("isn't sent elsewhere by the variables of a shell with fnox in it", async () => {
	const back = inEnvironment({ FNOX_PROFILE: "other", FNOX_NO_DEFAULTS: "false", __FNOX_SESSION: "x" });
	try {
		await store().save(save("A", "one"));
		assert.equal(await store().read("A"), "one");
	} finally {
		back();
	}
});

it("says plainly what is wrong", async () => {
	const secrets = store();
	await secrets.save(save("A", "one"));
	const wrongKey = inEnvironment({ FNOX_AGE_KEY_FILE: join(s.base, "none.txt") });
	await assert.rejects(secrets.read("A"), code("undecryptable"));
	assert.equal((await secrets.list()).length, 1, "the list needs no key");
	await secrets.save(save("B", "two"));
	wrongKey();
	const tools = join(s.base, "bin");
	await mkdir(tools);
	const noFnox = inEnvironment({ PATH: tools });
	await assert.rejects(secrets.read("A"), code("no-fnox"));
	noFnox();
	await writeFile(join(tools, "fnox"), "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });
	const hanging = inEnvironment({ PATH: `${tools}:${process.env.PATH}` });
	const started = Date.now();
	await assert.rejects(store({ limit: 300 }).read("A"), code("slow"));
	assert.ok(Date.now() - started < 5000);
	await writeFile(join(tools, "fnox"), "#!/bin/sh\necho 'the keyring is locked: hunter2' >&2\nexit 1\n");
	await assert.rejects(secrets.read("A"), (error: Error) => code("locked")(error) && !/hunter2/.test(error.message));
	hanging();
	await rm(s.config);
	await assert.rejects(secrets.list(), code("no-config"));
});
