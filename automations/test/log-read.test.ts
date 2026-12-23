// The log over all automations, as a person's own list answers it: filters, parts, days, counts, how long it is kept, and
// nothing of what they may not read. The rows are written into the stopped store, as months of runs would have.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import {
	type AutomationId,
	AutomationKind,
	type LogFilter,
	type LogPart,
	type LogRow,
	MyAutomations,
	type Summary,
} from "../contract.ts";
import { AutomationsStore } from "../store.ts";
import { as, asServer, automation, onStore, restart, type SettingsOver, type World, world } from "./world.ts";

const DAY = 86_400_000;
const ZONE = "Europe/Paris";
/** 09:00 in Paris, so that hours of the day before and after stay in their day. */
const at = (date: string, time = "09:00") => Date.parse(`${date}T${time}:00+01:00`);

let w: World;
let ids: { site: AutomationId; review: AutomationId; other: AutomationId };
const OFF = { enabled: false };
const daily: SettingsOver = {
	source: { kind: "schedule", times: { kind: "repeat", rule: "DTSTART:20261101T090000\nRRULE:FREQ=DAILY" } },
};
before(async () => {
	w = await world();
	const elsewhere = await asServer(w, async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: w.owner.person } as const;
		const input = { folder: w.folder };
		return (
			await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "Else", input, by }, ctx)
		).workspace;
	});
	ids = {
		site: await automation(w, daily, { name: "Site", ...OFF }),
		review: await automation(w, {}, { name: "Review", ...OFF }),
		other: await automation(w, daily, { name: "Other", workspace: elsewhere, ...OFF }),
	};
});
after(() => w.close());

/** Puts `rows` in the log, in place of all that were there. */
const put = (rows: readonly (Partial<Omit<LogRow, "at">> & Pick<LogRow, "automation"> & { readonly at: number })[]) =>
	restart(w, () =>
		onStore(w, (db, table) => {
			db.exec(`delete from "${table("log")}"`);
			const insert = db.prepare(
				`insert into "${table("log")}" (automation, run, at, dueAt, source, byHand, outcome, reason, error, summary, line, endedAt, session, conversation, entry, askedAt, mark, "$v") values (?, ?, ?, 0, ?, ?, ?, '', '', '', 'Said', 0, '', '', 0, 0, ?, 1)`,
			);
			db.exec("begin");
			for (const [i, row] of rows.entries())
				insert.run(
					row.automation,
					row.run ?? `r${i}`,
					row.at,
					row.source ?? "schedule",
					row.byHand ? 1 : 0,
					row.outcome ?? "done",
					i + 1,
				);
			db.exec("commit");
		}),
	);

/** Asks `who`'s own list. */
// biome-ignore lint/suspicious/noExplicitAny: the reference's type is as long as the contract; each answer is checked.
const asking = <T>(fn: (ref: any, ctx: Ctx<PiRoamPrincipal>) => Promise<T>, who: PiRoamPrincipal = w.owner) =>
	as(w, who, async (ctx) => {
		const ref = await ctx.get(MyAutomations, {});
		await until(ref.list, (list) => list.length > 0, within("the list", ctx));
		return fn(ref, ctx);
	});
const part = (filter: LogFilter = {}, after?: string, who?: PiRoamPrincipal): Promise<LogPart> =>
	asking((ref, ctx) => ref.runs({ filter, timeZone: ZONE, ...(after === undefined ? {} : { after }) }, ctx), who);
const shape = ({ days }: LogPart) => days.map((day) => [day.date, day.runs.length, day.many.length]);

it("lists every automation's runs by day, the newest first, and filters them alone and together", async () => {
	const { site, review } = ids;
	await put([
		{ automation: site, at: at("2026-12-20") },
		{ automation: site, at: at("2026-12-20", "23:59"), outcome: "failed" },
		{ automation: site, at: at("2026-12-21", "00:00"), byHand: true },
		{ automation: review, at: at("2026-12-21"), source: "webhook", outcome: "refused" },
		{ automation: review, at: at("2026-12-21", "10:00"), source: "webhook", outcome: "failed" },
		{ automation: review, at: at("2026-12-21", "11:00"), source: "webhook", outcome: "ignored" },
		{ automation: review, at: at("2026-12-22"), source: "file", outcome: "skipped" },
	]);
	const all = await part();
	assert.deepEqual(shape(all), [
		["2026-12-22", 1, 0],
		["2026-12-21", 3, 0],
		["2026-12-20", 2, 0],
	]);
	assert.deepEqual([all.failed, all.skipped, all.next], [2, 2, ""]);
	const count = async (filter: LogFilter) => (await part(filter)).days.flatMap((day) => day.runs).length;
	assert.deepEqual(
		[
			await count({ outcome: "failed" }),
			await count({ outcome: "skipped" }),
			await count({ automation: site }),
			await count({ from: "webhook" }),
			await count({ from: "file" }),
			await count({ from: "hand" }),
			await count({ from: "schedule" }),
			await count({ date: "2026-12-20" }),
			await count({ automation: review, outcome: "failed", from: "webhook", date: "2026-12-21" }),
			await count({ automation: review, outcome: "failed", date: "2026-12-20" }),
			await count({ automation: review, ignored: true }),
		],
		[2, 2, 3, 2, 1, 1, 2, 2, 1, 0, 4],
	);
	// The counts are of the other filters, whichever state is chosen.
	const failed = await part({ outcome: "failed", automation: review });
	assert.deepEqual([failed.failed, failed.skipped], [1, 2]);
});

it("makes one line of more than six a day, with the newest three failures beside it", async () => {
	const { site } = ids;
	const day = (date: string, count: number, failures: number) =>
		Array.from({ length: count }, (_, i) => ({
			automation: site,
			at: at(date, "01:00") + i * 60_000,
			outcome: i < failures ? ("failed" as const) : ("done" as const),
		}));
	await put([...day("2026-12-20", 6, 1), ...day("2026-12-21", 7, 0), ...day("2026-12-22", 120, 90)]);
	const all = await part();
	assert.deepEqual(shape(all), [
		["2026-12-22", 3, 1],
		["2026-12-21", 0, 1],
		["2026-12-20", 6, 0],
	]);
	const [line] = all.days[0]!.many;
	assert.deepEqual([line!.done, line!.failed, all.failed], [30, 90, 91]);
	assert.deepEqual(
		all.days[0]!.runs.map((run) => run.at - at("2026-12-22", "01:00")),
		[87, 88, 89].map((i) => i * 60_000),
	);
	// One state or one automation: each on its own.
	const failed = await part({ outcome: "failed", date: "2026-12-22" });
	assert.deepEqual([failed.days[0]!.runs.length, failed.days[0]!.many.length], [50, 0]);
	const rest = await part({ outcome: "failed", date: "2026-12-22" }, failed.next);
	assert.deepEqual([rest.days[0]!.runs.length, rest.next], [40, ""]);
});

it("goes on where a part ended: no run is lost or twice, also of one moment", async () => {
	const { site, review } = ids;
	const rows = Array.from({ length: 130 }, (_, i) => ({
		automation: i % 2 === 0 ? site : review,
		at: at("2026-12-22") - Math.floor(i / 4) * DAY,
	}));
	await put(rows);
	for (const filter of [{}, { from: "schedule" }, { automation: site }] as LogFilter[]) {
		const seen: string[] = [];
		for (let next: string | undefined; ; ) {
			const now: LogPart = await part(filter, next);
			seen.push(...now.days.flatMap((day) => day.runs.map((run) => run.run)));
			if (now.next === "") break;
			next = now.next;
		}
		const wanted = filter.automation === undefined ? 130 : 65;
		assert.deepEqual([seen.length, new Set(seen).size], [wanted, wanted], JSON.stringify(filter));
	}
});

it("gives a person nothing of what they may not read, and no line of what they may not edit", async () => {
	const { site, other } = ids;
	await put([
		{ automation: site, at: at("2026-12-22"), outcome: "failed" },
		{ automation: site, at: at("2026-12-22", "10:00") },
		{ automation: other, at: at("2026-12-22"), outcome: "failed" },
		{ automation: other, at: at("2026-12-22", "10:00") },
	]);
	assert.deepEqual([(await part()).failed, (await part()).days[0]!.runs.length], [2, 4]);
	const viewer = await person(w.t, { name: "Vera", in: [w.home], role: "viewer" }, context);
	const theirs = await part({}, undefined, viewer);
	assert.equal(theirs.failed, 1);
	assert.deepEqual(new Set(theirs.days[0]!.runs.map((run) => run.automation)), new Set([site]));
	assert.ok(theirs.days[0]!.runs.every((run) => run.line === ""));
	assert.deepEqual((await part({ automation: other }, undefined, viewer)).days, []);
	assert.equal(await asking((ref, ctx) => ref.place({ automation: other, run: "r2" }, ctx), viewer), null);
	const summary: Summary = await asking((ref, ctx) => ref.summary({}, ctx), viewer);
	assert.ok(summary.recent.every((each) => each.automation !== other));
});

it("keeps 90 days, however often an automation runs, and the newest hundred calls of strangers", async () => {
	const { site, review } = ids;
	const now = Date.now();
	await put([
		...Array.from({ length: 26_000 }, (_, i) => ({ automation: site, at: now - i * 300_000 })),
		...Array.from({ length: 1_200 }, (_, i) => ({
			automation: site,
			at: now - 91 * DAY - i * 60_000,
			run: `old${i}`,
		})),
		{ automation: review, at: now - DAY, source: "webhook" as const },
	]);
	const count = () =>
		asServer(w, async (ctx) => {
			const store = await ctx.get(AutomationsStore, {});
			await store.tidyLog({ before: (now - 90 * DAY) as never }, ctx);
			return (await store.logged({ automation: site, run: "old0" }, ctx)) === null;
		});
	assert.ok(await count());
	const timed = async (what: string, fn: () => Promise<unknown>) => {
		const started = performance.now();
		await fn();
		const took = performance.now() - started;
		assert.ok(took < 500, `${what} took ${Math.round(took)} ms`);
	};
	await part();
	await timed("the log", () => part());
	await timed("one automation's", () => part({ automation: site }));
	await timed("its failures", () => part({ automation: site, outcome: "failed" }));
	await timed("the summary", () => asking((ref, ctx) => ref.summary({}, ctx)));

	await asServer(w, async (ctx) => {
		const store = await ctx.get(AutomationsStore, {});
		for (let i = 0; i < 1_000; i++)
			await store.rejected({ automation: review, summary: `POST ${i}`, bytes: 0, reason: "bad-token" }, ctx);
	});
	const refused = await part({ automation: review });
	assert.equal(refused.skipped, 100);
	assert.equal(refused.days.flatMap((day) => day.runs).length, 50);
	// The engine keeps more of them: a start brings none back.
	await restart(w);
	await new Promise((resolve) => setTimeout(resolve, 1_000));
	assert.equal((await part({ automation: review })).skipped, 100);
	const all = await as(w, w.owner, async (ctx) =>
		(await ctx.get(AutomationKind.contract, { workspace: w.home, thing: review })).log!({ limit: 100 }, ctx),
	);
	assert.equal(all.runs.length, 100);
	assert.ok(all.runs.every((run, i) => i === 0 || run.at <= all.runs[i - 1]!.at));
	const real = await asServer(w, async (ctx) =>
		(await ctx.get(AutomationsStore, {})).logged({ automation: review, run: "r27200" }, ctx),
	);
	assert.notEqual(real, null);
});
