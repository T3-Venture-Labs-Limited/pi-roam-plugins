// A fnox of the tests' own: a config with a fresh age key and other profiles beside, reached through a link as the
// real one is. Every value is made up. Nothing here touches the real config: each call names this one.

import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Scratch = {
	readonly base: string;
	/** The folder `XDG_CONFIG_HOME` names. */
	readonly home: string;
	/** The link fnox reads, and the file behind it. */
	readonly config: string;
	readonly target: string;
	/** A folder for the store's private copies. */
	readonly folder: string;
	readonly key: string;
	/** The variables that send fnox to this config. */
	readonly env: Readonly<Record<string, string>>;
	/** Runs fnox on the profile as a terminal would; answers what it printed. */
	fnox(args: readonly string[], input?: string, cwd?: string): Promise<string>;
	text(): Promise<string>;
	close(): Promise<void>;
};

/** What stands in the config before the tests: 250 secrets of another profile, comments, about 150 KB. */
function firstText(recipient: string): string {
	const others = Array.from(
		{ length: 250 },
		(_, at) => `OTHER_${at} = { provider = "age", value = "${"QUJD".repeat(145)}" }`,
	);
	return `# Every secret of this machine.
default_provider = "age"

[providers.age]
type = "age"
recipients = ["${recipient}"]

[secrets]
SHARED = { default = "shared-by-all" } # loads everywhere

[profiles.other.secrets]
${others.join("\n")}
`;
}

export async function scratch(): Promise<Scratch> {
	const base = await realpath(await mkdtemp("/tmp/secrets-test-"));
	const key = join(base, "key.txt");
	execFileSync("age-keygen", ["-pq=false", "-o", key], { stdio: "pipe" });
	const recipient = /age1\w+/.exec(readFileSync(key, "utf8"))![0];
	const home = join(base, "config-home");
	const target = join(base, "dotfiles", "config.toml");
	const config = join(home, "fnox", "config.toml");
	const folder = join(base, "copies");
	await mkdir(join(home, "fnox"), { recursive: true });
	await mkdir(join(base, "dotfiles"));
	await mkdir(join(base, "elsewhere"));
	await writeFile(target, firstText(recipient), { mode: 0o644 });
	await symlink(target, config);
	const env = { XDG_CONFIG_HOME: home, FNOX_AGE_KEY_FILE: key };
	return {
		base,
		home,
		config,
		target,
		folder,
		key,
		env,
		fnox: (args, input = "", cwd = join(base, "elsewhere")) =>
			new Promise((done, failed) => {
				const child = execFile(
					"fnox",
					["--non-interactive", "-P", "pi-roam", ...args],
					{ cwd, env: { PATH: process.env.PATH, HOME: base, ...env }, timeout: 20_000 },
					(error, stdout) => (error === null ? done(stdout) : failed(error)),
				);
				child.stdin!.end(input);
			}),
		text: () => readFile(target, "utf8"),
		close: () => rm(base, { recursive: true, force: true }),
	};
}

/** Runs `use` with the scratch's variables in this process's environment. */
export function inEnvironment(env: Readonly<Record<string, string>>): () => void {
	const before = Object.keys(env).map((name) => [name, process.env[name]] as const);
	Object.assign(process.env, env);
	return () => {
		for (const [name, value] of before) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	};
}
