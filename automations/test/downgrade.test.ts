// Going back to the version before the log and forward again: every automation keeps running, no time starts twice, and
// the log misses and repeats nothing. The older code comes from this repository's history; without it, skipped.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { AutomationKind } from "../contract.ts";
import {
	as,
	automation,
	holding,
	logOf,
	onStore,
	ROOT,
	restart,
	runsOf,
	untilLog,
	untilRuns,
	type World,
	world,
} from "./world.ts";

/** The last commit whose automations have no log. */
const BEFORE = "4030721";
const REPOSITORY = join(ROOT, "..");
const has = (() => {
	try {
		execFileSync("git", ["cat-file", "-e", `${BEFORE}:automations/store.ts`], { cwd: REPOSITORY, stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();

/** Beside the plugin, so that it finds the same packages. */
const dir = has ? mkdtempSync(join(REPOSITORY, ".downgrade-")) : "";
let w: World;
after(async () => {
	await w?.close();
	if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

it("works after 0.2, 0.3, 0.2 and 0.3 on one Pi", { skip: has ? false : "no history here" }, async () => {
	const [plugin, older, newer] = ["plugin", "older", "newer"].map((name) => join(dir, name)) as [
		string,
		string,
		string,
	];
	mkdirSync(older);
	const archive = execFileSync("git", ["archive", `${BEFORE}:automations`], { cwd: REPOSITORY, maxBuffer: 1 << 26 });
	execFileSync("tar", ["-x", "-C", older], { input: archive });
	cpSync(ROOT, newer, { recursive: true, filter: (from) => !/node_modules/.test(from.slice(ROOT.length)) });
	for (const each of [older, newer])
		cpSync(join(ROOT, "node_modules"), join(each, "node_modules"), { recursive: true });
	/** Puts version `next` in the plugin's place. */
	const put = (next: string, last?: string) => {
		if (last !== undefined) renameSync(plugin, last);
		renameSync(next, plugin);
	};
	put(older);
	w = await world(["Hello."], {}, plugin);
	const id = await automation(w, {});
	const ran = async (count: number) => {
		await holding(w, id, (ref, ctx) => ref.runNow!({}, ctx));
		await untilRuns(w, id, (runs) => runs.length === count && runs[0]!.status === "delivered");
	};
	/** As `ran`, with the version before: its own contract, and its rows read beside it. */
	const ranBefore = async (count: number) => {
		const [first] = AutomationKind.info.versions;
		await as(w, w.owner, async (ctx) => {
			const ref = await ctx.get(first!.contract as unknown as typeof AutomationKind.contract, {
				workspace: w.home,
				thing: id,
			});
			await ref.runNow!({}, ctx);
		});
		for (let turn = 0; ; turn++) {
			let rows: { status: string }[] = [];
			onStore(w, (db, table) => {
				rows = db.prepare(`select status from "${table("runs")}" order by at desc`).all() as typeof rows;
			});
			if (rows.length === count && rows[0]!.status === "delivered") return;
			assert.ok(turn < 200, JSON.stringify(rows));
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	};
	await ranBefore(1);
	// A row of every status of the version before.
	await w.t.stop(context);
	onStore(w, (db, table) => {
		const runs = table("runs");
		const columns = (db.prepare(`pragma table_info("${runs}")`).all() as { name: string }[]).map(
			({ name }) => `"${name}"`,
		);
		for (const [status, reason] of [
			["skipped", "missed"],
			["skipped", "filtered"],
			["failed", ""],
			["rejected", "bad-token"],
		]) {
			const values = columns.map((column) =>
				column === '"run"'
					? `'${status}-${reason}'`
					: column === '"status"'
						? `'${status}'`
						: column === '"reason"'
							? `'${reason}'`
							: column,
			);
			db.exec(
				`insert into "${runs}" (${columns.join()}) select ${values.join()} from "${runs}" where run like 'run-%' limit 1`,
			);
		}
	});
	put(newer, older);
	w.t = await w.t.restart(context);
	const words = (rows: readonly { outcome: string }[]) => rows.map((row) => row.outcome).sort();
	assert.deepEqual(words(await untilLog(w, id, (rows) => rows.length === 5)), [
		"failed",
		"ignored",
		"refused",
		"skipped",
		"started",
	]);
	await ran(6);
	await untilLog(w, id, (rows) => rows.length === 6 && rows.some((row) => row.outcome === "done"));

	await restart(w, () => put(older, newer));
	await ranBefore(7);

	await restart(w, () => put(newer, older));
	const rows = await untilLog(w, id, (now) => now.length === 7);
	assert.deepEqual(words(rows), ["done", "failed", "ignored", "refused", "skipped", "started", "started"]);
	await ran(8);
	await untilLog(w, id, (now) => now.length === 8 && now.filter((row) => row.outcome === "done").length === 2);
	assert.equal(new Set((await runsOf(w, id)).map((row) => row.run)).size, 8);
	assert.equal(new Set((await logOf(w, id)).map((row) => row.run)).size, 8);
	assert.deepEqual(w.t.errors, []);
});
