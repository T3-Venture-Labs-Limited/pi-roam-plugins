// A throwaway Pi to look at: a real server with a fake model, made-up automations and three weeks of made-up runs, some
// of them real sessions. Prints where it is and a token for the browser's storage, and stops with its process:
//   node --import @earendil-works/pi-roam/v1/testing/register test/demo.ts [many]
// `many`: 26,000 runs more of one automation, and twenty automations.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { AutomationId } from "../contract.ts";
import { asServer, automation, holding, logOf, onStore, restart, type SettingsOver, untilLog, world } from "./world.ts";

const many = process.argv.includes("many");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const w = await world(
	[
		"Two calls today, and the **pricing page** is due.\n\n1. Call at 11:00\n2. Call at 15:00",
		"2 need you, 1 can be merged.",
		callAnswer("bash", { command: "sleep 86400" }),
	],
	{ idleMs: 60_000 },
);
const daily = (rule: string, start = "20261101T090000") => ({
	source: {
		kind: "schedule" as const,
		times: { kind: "repeat" as const, rule: `DTSTART:${start}\nRRULE:FREQ=${rule}` },
	},
});
const make = (name: string, settings: SettingsOver, enabled = true) => automation(w, settings, { name, enabled });
const ONE = { target: { session: "one" as const } };
const briefing = await make("Morning briefing", {
	...daily("DAILY"),
	prompt:
		"Look at my calendar, open tasks and overnight messages. Tell me the three things that matter today, and what can wait.",
});
const pulls = await make("Open pull requests", {
	...daily("WEEKLY;BYDAY=MO,TU,WE,TH,FR", "20261102T100000"),
	...ONE,
	prompt: "Check my open pull requests. Say which need me, which wait for someone else, and which can be merged.",
});
const numbers = await make("Weekly numbers", { ...daily("WEEKLY;BYDAY=MO", "20261102T083000"), ...ONE });
const rivals = await make("Competitor watch", daily("WEEKLY;BYDAY=TU,FR", "20261103T160000"));
const site = await make("Website check", { ...daily("MINUTELY;INTERVAL=30", "20261101T000000"), ...ONE });
const review = await make("Review new pull request", { source: { kind: "webhook", auth: "token", events: [] } });
const meeting = await make("Meeting summary", {
	source: { kind: "file", folder: w.folder, pattern: "transcript.md", settleSeconds: 1 },
});
await make("Month-end report", daily("MONTHLY;BYMONTHDAY=-1", "20261031T170000"));
await make("Backup reminder", daily("WEEKLY;BYDAY=SU", "20261101T200000"), false);
if (many) for (let i = 10; i <= 20; i++) await make(`Automation ${i}`, daily("DAILY", `20261101T${i}0000`));

const run = (id: AutomationId) => holding(w, id, (ref, ctx) => ref.runNow!({}, ctx));
await run(briefing);
await untilLog(w, briefing, (rows) => rows[0]?.outcome === "done");
await run(pulls);
await untilLog(w, pulls, (rows) => rows[0]?.outcome === "done");
await run(pulls);
await untilLog(w, pulls, (rows) => rows.length === 2 && rows[0]?.outcome === "done");

const now = Date.now();
const midnight = (add: number) => {
	const day = new Date(now);
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() + add);
};
const real = new Map<AutomationId, { session: string; conversation: string; entry: number }>();
for (const id of [briefing, pulls]) real.set(id, (await logOf(w, id))[0]!);
const SAID = {
	[briefing]: [
		"Two calls today, and the pricing page is due",
		"Quiet day: one call at 15:00",
		"Three things matter today",
	],
	[pulls]: ["2 need you, 1 can be merged", "Nothing needs you", "3 wait for a review"],
	[numbers]: ["Sign-ups up 12%, revenue flat"],
	[rivals]: ["One new pricing page, compared with ours", "Nothing new since Tuesday"],
	[site]: ["All pages answer"],
	[review]: ["2 remarks, one about a missing test", "Looks good, nothing to change"],
	[meeting]: ["4 decisions, 3 tasks for you"],
} as Record<AutomationId, string[]>;

await restart(w, () =>
	onStore(w, (db, table) => {
		const insert = db.prepare(
			`insert into "${table("log")}" (automation, run, at, dueAt, source, byHand, outcome, reason, error, summary, line, endedAt, session, conversation, entry, askedAt, mark, "$v") values (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1)`,
		);
		let mark = 1_000;
		const add = (id: AutomationId, at: number, source: string, summary = "", outcome = "done", why = ["", ""]) => {
			if (at > now) return;
			const said = SAID[id]!;
			const place = real.get(id) ?? { session: "018f0000-0000-7000-8000-000000000000", conversation: "1", entry: 1 };
			const none = outcome === "skipped" || outcome === "refused" || outcome === "ignored";
			const line = outcome === "done" ? said[Math.floor(at / DAY) % said.length]! : "";
			const ended = none ? 0 : at + 40_000 + (Math.floor(at / HOUR) % 7) * 60_000;
			insert.run(
				id,
				`made-${at}`,
				at,
				source === "schedule" ? at : 0,
				source,
				outcome,
				why[0]!,
				why[1]!,
				summary,
				line,
				ended,
				none ? "" : place.session,
				none ? "" : place.conversation,
				none ? 0 : place.entry,
				mark++,
			);
		};
		const OVERLOADED = ["model_error", "Overloaded, tried 3 times"];
		db.exec("begin");
		for (let back = many ? 89 : 22; back >= 0; back--) {
			const day = midnight(-back).getTime();
			const weekday = new Date(day).getDay();
			add(
				briefing,
				day + 9 * HOUR,
				"schedule",
				"",
				back === 3 ? "skipped" : "done",
				back === 3 ? ["missed", ""] : undefined,
			);
			if (weekday > 0 && weekday < 6)
				add(
					pulls,
					day + 10 * HOUR,
					"schedule",
					"",
					back === 5 ? "failed" : "done",
					back === 5 ? OVERLOADED : undefined,
				);
			if (weekday === 1) add(numbers, day + 8.5 * HOUR, "schedule");
			if (weekday === 2 || weekday === 5) add(rivals, day + 16 * HOUR, "schedule");
			for (let half = 0; half < 48; half++)
				add(
					site,
					day + (half * HOUR) / 2,
					"schedule",
					"",
					back === 0 && half === 1 ? "failed" : "done",
					back === 0 && half === 1 ? OVERLOADED : undefined,
				);
			if (many) for (let five = 0; five < 288; five++) add(numbers, day + five * 5 * 60_000 + 1, "schedule");
			if (back % 2 === 1) add(review, day + 13.7 * HOUR, "webhook", `Pull request ${430 - back} opened`);
			if (back % 4 === 1)
				add(review, day + 18.85 * HOUR, "webhook", "POST from 203.0.113.20", "refused", ["bad-token", ""]);
			if (back % 4 === 1) add(review, day + 19 * HOUR, "webhook", "ping", "ignored", ["filtered", ""]);
			if (back % 3 === 1) add(meeting, day + 11.1 * HOUR, "file", "transcript.md in Product call");
		}
		db.exec("commit");
	}),
);

// The script's third answer in that session works on for a day.
await run(pulls);

const issued = await asServer(w, async (ctx) =>
	(await ctx.get(SignIns, {})).issue(
		{
			person: w.owner.person,
			name: w.owner.name,
			provider: "test",
			subject: w.owner.person,
			label: "demo",
			kind: "browser",
		},
		ctx,
	),
);
console.log(
	JSON.stringify({
		url: `http://127.0.0.1:${w.t.port}`,
		key: SIGN_IN_STORAGE,
		token: issued.token,
		home: w.home,
		briefing,
		pulls,
		review,
		site,
	}),
);
process.on("SIGTERM", () => void w.close().finally(() => process.exit(0)));
process.on("SIGINT", () => void w.close().finally(() => process.exit(0)));
setInterval(() => {}, HOUR);
