// What the tests share: a made-up home with a vault, notes and project folders, a stand-in for Jev on this machine, and
// a stand-in for fnox. Nothing here reaches his notes, his keys or the network.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { FAKES } from "../env.ts";

export const ABOUT = `---
type: memory
scope: global
---
# About Sam

## Who
- Sam runs a small tea shop and a bakery. (you, 2026-10-02)
- Explain things in short words. (you, 2026-11-20)
`;

export const BAKERY = `---
type: memory
scope: project
folders:
  - "~/projects/bakery"
  - "~/shared/bakery"
retired:
  - "~/projects/old-bakery"
---
# Bakery

## Always
- The bakery opens at seven. (you, 2026-12-01)

## Details
### Oven
- The oven is a Miwe and needs forty minutes. (file, 2026-11-05)
- Invoices for flour go to the new account. (you, 2026-12-10)

## History
- Flour: bought from Rivers, now from the mill. (you, 2026-11-01)
`;

export const PEOPLE = `---
type: memory
scope: global
---
# People and things

## People
- **Wilma** (person): bakes the sourdough at the bakery. (you, 2026-11-11)
- **Peter** (person): repairs the espresso machine. (you, 2026-11-12)
`;

/** A made-up home, and the environment that names it; `close` puts everything back. */
export type Home = {
	readonly dir: string;
	/** Writes `text` to a file in it. */
	write(path: string, text: string): string;
	/** What Jev was asked, as it was sent. */
	readonly asked: Sent[];
	/** How Jev answers: as usual, slowly, or with an error's number. */
	jev: "usual" | "slow" | number;
	close(): Promise<void>;
};

export type Sent = {
	readonly body: string;
	readonly state: Record<string, unknown>;
	readonly questions: Record<string, { readonly type: string; readonly instructions: string }>;
	readonly key: string | undefined;
};

/** Words a stand-in can match on. */
const long = (text: string) => new Set(text.toLowerCase().match(/[a-z]{5,}/g) ?? []);
const shared = (one: string, other: string) => [...long(one)].filter((word) => long(other).has(word)).length;

export async function madeUpHome({ key = "a-made-up-key" }: { readonly key?: string } = {}): Promise<Home> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "vault-memory-test-")));
	const asked: Sent[] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", async () => {
			const { state, questions } = JSON.parse(body) as Sent;
			asked.push({ body, state, questions, key: request.headers.authorization });
			if (home.jev === "slow") await new Promise((done) => setTimeout(done, 4_000));
			if (typeof home.jev === "number") {
				response.writeHead(home.jev).end("{}");
				return;
			}
			const answers = Object.fromEntries(
				Object.entries(questions).map(([name, { type }]) => [name, { type, [type]: judged(name, state) }]),
			);
			response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ answers }));
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	const fnox = join(dir, "fnox");
	const write = (path: string, text: string) => {
		const full = join(dir, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, text);
		return full;
	};
	writeFileSync(
		fnox,
		`#!/bin/sh\ncase "$*" in *"-P pi-roam --no-defaults get OPENROUTER_API_KEY") ${key === "" ? "exit 1" : `echo "${key}"`};; *) exit 2;; esac\n`,
		{ mode: 0o755 },
	);
	write("vault/Memory/About me.md", ABOUT);
	write("vault/Memory/Projects/Bakery.md", BAKERY);
	write("vault/Memory/People and things.md", PEOPLE);
	mkdirSync(join(dir, "projects", "bakery"), { recursive: true });
	const names: Record<string, string> = {
		[FAKES.home]: dir,
		[FAKES.vault]: join(dir, "vault"),
		[FAKES.fnox]: fnox,
		[FAKES.jev]: `http://127.0.0.1:${port}/`,
		[FAKES.first]: "0",
	};
	const before = Object.fromEntries(Object.keys(names).map((name) => [name, process.env[name]]));
	Object.assign(process.env, names);
	const home: Home = {
		dir,
		write,
		asked,
		jev: "usual",
		close: async () => {
			server.closeAllConnections();
			await new Promise((done) => server.close(done));
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
			rmSync(dir, { recursive: true, force: true });
		},
	};
	return home;
}

/** The stand-in's judgement: how many long words two texts share. "opens at N" against another N is a contradiction. */
function judged(name: string, state: Record<string, unknown>): number {
	const passages = (state.passages ?? {}) as Record<string, string>;
	const pair = /^(\d+)-(\d+)$/.exec(name);
	if (pair !== null) {
		const [one, other] = [passages[`p${pair[1]}`]!, passages[`p${pair[2]}`]!].map(
			(text) => /costs (\d+)/.exec(text)?.[1],
		);
		return one !== undefined && other !== undefined && one !== other ? 0.9 : 0.1;
	}
	if (passages[name] !== undefined) return Math.min(3, 1.5 * shared(String(state.looking_for), passages[name]));
	const note = (state.notes as Record<string, string>)[name]!;
	if (state.new_statement !== undefined) return shared(String(state.new_statement), note) > 0 ? 0.9 : 0.05;
	return shared(String(state.message), note) > 0 ? 0.9 : 0.1;
}

/** Runs git in `folder` at a made-up time. */
export function git(folder: string, date: string, ...args: string[]): void {
	execFileSync("git", ["-C", folder, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
		env: {
			PATH: process.env.PATH,
			HOME: folder,
			GIT_AUTHOR_DATE: date,
			GIT_COMMITTER_DATE: date,
			GIT_CONFIG_NOSYSTEM: "1",
		},
		stdio: "ignore",
	});
}
