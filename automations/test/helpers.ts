// ohmydsh's packages/triggers tests/host/helpers.ts (MIT, Superdao): what its watcher tests share.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function tempDir(prefix = "triggers-"): Promise<{ dir: string; cleanup: () => Promise<void> }> {
	const dir = await mkdtemp(join(tmpdir(), prefix));
	return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

export const log = { info: () => {}, warn: () => {} };

export async function until(cond: () => boolean | Promise<boolean>, timeoutMs = 5000, stepMs = 20): Promise<void> {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end) {
		if (await cond()) return;
		await new Promise((r) => setTimeout(r, stepMs));
	}
	throw new Error("condition not met in time");
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
