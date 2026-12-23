// An apply of the plugin's own code, on a copy of it: the old code's timer, watchers and deliveries go with it, the new
// code's take over, and nothing runs twice. Switched off, nothing of either is left.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { appendFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";
import { sleep } from "./helpers.ts";
import { automation, holding, localIn, ROOT, runsOf, untilRuns, type World, world } from "./world.ts";

let w: World;
let copies: string;
after(async () => {
	await w?.close();
	await rm(copies, { recursive: true, force: true });
});

/** How many watches the kernel holds for this process on `folder`: one per watcher that lives. */
function watches(folder: string): number {
	const inode = `ino:${statSync(folder).ino.toString(16)} `;
	return readdirSync("/proc/self/fdinfo").reduce((count, fd) => {
		try {
			const lines = readFileSync(`/proc/self/fdinfo/${fd}`, "utf8").split("\n");
			return count + lines.filter((line) => line.startsWith("inotify") && line.includes(inode)).length;
		} catch {
			// A descriptor closed meanwhile.
			return count;
		}
	}, 0);
}

it("leaves no timer or watcher of the old code, and runs each thing once", async () => {
	copies = await mkdtemp(join(tmpdir(), "automations-apply-"));
	const copy = join(copies, basename(ROOT.replace(/\/$/, "")));
	await cp(ROOT, copy, { recursive: true, filter: (path) => !path.startsWith(join(ROOT, "test")) });
	w = await world(["Done."], { plugins: [copy, TEST_MODEL_PROVIDER], bases: "installed" });
	const root = join(w.folder, "in");
	await mkdir(join(root, "a", "b"), { recursive: true });
	const watched = () => watches(root);
	assert.equal(watched(), 0);
	const file = await automation(w, {
		source: { kind: "file", folder: root, pattern: "*.txt", settleSeconds: 0 },
	});
	const timed = await automation(w, {
		source: {
			kind: "schedule",
			times: { kind: "once", at: localIn(9_000, "Asia/Jakarta"), timeZone: "Asia/Jakarta" },
		},
	});
	await sleep(500);
	assert.equal(watched(), 1, "it watches");

	for (const edit of [1, 2]) {
		const changed = w.t.plugins.value;
		await appendFile(join(copy, "server.ts"), `\n// edit ${edit}\n`);
		await until(w.t.plugins, (now) => now !== changed, within("the edit", context));
		const { errors } = (await w.t.apply(context)) as unknown as { errors?: readonly unknown[] };
		assert.deepEqual(errors ?? [], []);
		await sleep(500);
		assert.equal(watched(), 1, `after apply ${edit}`);
	}

	await writeFile(join(root, "a", "one.txt"), "x");
	await untilRuns(w, file, (runs) => runs[0]?.status === "delivered");
	await untilRuns(w, timed, (runs) => runs[0]?.status === "delivered");
	await sleep(500);
	assert.equal((await runsOf(w, file)).length, 1);
	assert.equal((await runsOf(w, timed)).length, 1);

	await holding(w, file, (ref, ctx) => ref.switchOn!({ on: false }, ctx));
	await sleep(300);
	assert.equal(watched(), 0, "nothing is watched once it is off");
	assert.deepEqual(w.t.errors, []);
});
