// The Automations page on page stand-ins: the calendar, the log, the list, their address, and what a press does. The
// server's answers come from a stand-in that groups as the server does (`mine.ts`).
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, ordered, type SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	AutomationKind,
	AutomationsApp,
	AutomationsView,
	RunRow as EngineRun,
	type ListedAutomation,
	type LogRow,
	type Settings,
	type Status,
	SwitchesKind,
} from "../contract.ts";
import { type Place, pageRoute } from "../route.ts";
import web from "../web.tsx";
import { dateAt, daysOn, midnight } from "../words.ts";
import { listed, mine, PI, ran } from "./mine.ts";

const switches = ids.thing("switches", SwitchesKind);
const DAY = 86_400_000;
const HOUR = 3_600_000;
const today = dateAt(Date.now());
/** The Monday of this week, and a moment of a day of it. */
const monday = daysOn(today, -((midnight(today).getDay() + 6) % 7));
const on = (date: string, hour: number) => midnight(date).getTime() + hour * HOUR;

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let own: ReturnType<typeof mine>;
const calls: string[] = [];
afterEach(async () => {
	await page.close(context);
	mock.restoreAll();
	calls.length = 0;
});

const STATUS: Status = {
	nextAt: 0 as EpochMs,
	failures: 0,
	off: "",
	actsAs: { kind: "server" },
	hookPath: "",
	secretHint: "",
	session: "" as SessionId,
	paused: false,
};
const SETTINGS = {
	description: "",
	source: { kind: "schedule", times: { kind: "repeat", rule: "DTSTART:20261220T090000\nRRULE:FREQ=DAILY" } },
	prompt: "Tell me what matters today.",
	limits: { perHour: 12, gapSeconds: 10, eventChars: 12_000, catchUpHours: 6 },
	target: { session: "one", model: null, tools: "all", title: "", location: null },
} as Settings;

type Seed = {
	readonly rows?: readonly LogRow[];
	readonly at?: Place;
	readonly address?: string;
	/** The page's own width in pixels. */
	readonly width?: number;
	readonly ticks?: readonly string[];
	readonly top?: boolean;
};

async function open(automations: readonly ListedAutomation[], seed: Seed = {}) {
	own = mine(automations, seed.rows);
	const paused = standInValue<boolean>(false);
	const runs = standInRows("runs", ordered(EngineRun, { key: ["run"] }), []);
	const piece = pageRoute.format(seed.at ?? { tab: "calendar", view: "week" });
	page = await pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					...(seed.top === false
						? []
						: [
								{
									thing: switches,
									kind: SwitchesKind.name,
									name: "Automations",
									ticks: ["read", "pause", "import"],
								},
							]),
					...automations.map((row) => ({
						thing: row.automation,
						kind: AutomationKind.name,
						name: row.name,
						ticks: [...(seed.ticks ?? ["read", "edit"])],
					})),
				],
			},
			serve: [
				runs,
				own.standIn,
				standIn(SwitchesKind, ({ self }) => ({
					paused: () => paused.watch(self),
					pauseAll: async ({ paused: next }: { paused: boolean }) => {
						paused.set(next);
						own.paused.set(next);
						return null;
					},
					importOhmydsh: async () => ({ rows: [], found: false }),
				})),
				standIn(AutomationKind, ({ self, thing }) => ({
					settings: () => standInValue<Settings>(SETTINGS).watch(self),
					enabled: () => standInValue<boolean>(true).watch(self),
					status: () => standInValue<Status>(STATUS).watch(self),
					runs: () => runs.list(self, "runs").value,
					moreRuns: async () => null,
					log: async () => ({ runs: [] }),
					change: async () => null,
					switchOn: async ({ on: next }: { on: boolean }) => {
						calls.push(`switch ${thing} ${next}`);
						return null;
					},
					runNow: async () => {
						calls.push(`run ${thing}`);
						return {} as EngineRun;
					},
					preview: async () => ({ prompt: "", title: "" }),
					newSecret: async () => ({ secret: "" }),
				})),
			],
			builtIns: ["chrome", "coding", "things", "transcript", "mentions", "preferences"],
			facets: [{ name: "superdao.automations", facet: web }],
			address:
				seed.address ??
				`/w/${PI}/t/${switches}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?view=${AutomationsView}`,
			sizes: [{ selector: "[data-automations-page]", width: seed.width ?? 1_000 }],
		},
		context,
	);
	page.render(<Page />);
	await until(() => assert.ok(one("[data-automations-page]") !== null, "the page"));
}

const until = (check: () => void) => waitFor(check, { timeout: 5_000 });
const one = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const press = async (selector: string) => {
	await until(() => assert.ok(one(selector) !== null, selector));
	await page.user.click(one(selector)!);
};
/** What a day of the calendar shows, in its order. */
const inDay = (date: string) =>
	all(`[data-automations-day="${date}"] :is([data-automation-run], [data-automations-now])`).map((each) =>
		each.hasAttribute("data-automations-now") ? "now" : `${each.dataset.automationRun} ${each.textContent}`,
	);
const piece = () => decodeURIComponent(location.pathname.split("/-/")[1] ?? "");

const BRIEFING = listed("Briefing");
const SITE = listed("Site check", {
	source: {
		kind: "schedule",
		times: { kind: "repeat", rule: "DTSTART:20261220T000000\nRRULE:FREQ=MINUTELY;INTERVAL=30" },
	},
});
const REVIEW = listed("Review", { source: { kind: "webhook", auth: "token", events: [] } });

describe("the calendar", () => {
	it("shows what ran and what comes in each day, with a line for now, and a planned time become a run, once", async () => {
		const now = Date.now();
		const before = ran(BRIEFING, now - 1_000);
		const soon = { automation: BRIEFING.automation, at: (now + 60_000) as EpochMs };
		await open([BRIEFING], { rows: [before] });
		own.planned([soon, { ...soon, at: on(daysOn(monday, 7), 9) as EpochMs }]);
		await until(() => assert.equal(inDay(today).length, 3));
		const kinds = () => inDay(today).map((each) => each.split(" ")[0]);
		// A minute from now may be tomorrow.
		if (dateAt(soon.at) === today) assert.deepEqual(kinds(), ["done", "now", "planned"]);
		mock.method(Date, "now", () => soon.at + 1_000);
		own.planned([]);
		own.runs([before, ran(BRIEFING, soon.at, { outcome: "running", line: "" })]);
		await until(() => assert.deepEqual(kinds(), ["done", "running", "now"]));
		assert.deepEqual(page.errors, []);
	});

	it("moves its line to the next day as midnight passes", async () => {
		await open([BRIEFING]);
		await until(() => assert.deepEqual(inDay(today), ["now"]));
		const next = daysOn(today, 1);
		mock.method(Date, "now", () => midnight(next).getTime() + 1_000);
		own.runs([]);
		await until(() => assert.ok(one("[data-today]")?.textContent === String(Number(next.slice(8)))));
		assert.deepEqual(inDay(today), []);
	});

	it("goes back and on by weeks and months that start on Monday, keeps them in the address, and comes back to today", async () => {
		await open([BRIEFING]);
		await press('[aria-label="Week after"]');
		await until(() => assert.equal(piece(), `calendar/week/${daysOn(today, 7)}`));
		assert.equal(all("section[data-automations-day]")[0]!.dataset.automationsDay, daysOn(monday, 7));
		await press("[data-automations-today]");
		await until(() => assert.equal(piece(), ""));
		await page.user.click(page.screen.getByRole("button", { name: "Month" }));
		await until(() => assert.equal(piece(), "calendar/month"));
		await until(() => assert.ok(one("[data-automations-calendar=month]") !== null));
		const boxes = all("[data-automations-calendar=month] [data-automations-day]").map(
			(day) => day.dataset.automationsDay!,
		);
		assert.ok(boxes.length % 7 === 0 && boxes.includes(today) && midnight(boxes[0]!).getDay() === 1);
		await page.close(context);
		// August 2027 begins on a Sunday and has 31 days: six weeks.
		await open([BRIEFING], { at: { tab: "calendar", view: "month", date: "2027-08-15" } });
		const six = all("[data-automations-calendar] [data-automations-day]").map((day) => day.dataset.automationsDay!);
		assert.deepEqual([six.length, six[0], six.at(-1)], [42, "2027-07-26", "2027-09-05"]);
	});

	it("says how far back runs are kept and how far ahead times are planned", async () => {
		await open([BRIEFING], { at: { tab: "calendar", view: "week", date: daysOn(today, -120) } });
		await page.screen.findByText(/kept for 90 days/);
		await page.close(context);
		await open([BRIEFING], { at: { tab: "calendar", view: "week", date: daysOn(today, 400) } });
		await page.screen.findByText(/planned one year ahead/);
	});

	it("makes one line of many a day, whose press shows that day's single runs", async () => {
		const rows = Array.from({ length: 9 }, (_, i) =>
			ran(SITE, on(monday, 1) + i * 60_000, i === 4 ? { outcome: "failed", error: "Overloaded", line: "" } : {}),
		);
		await open([SITE], { rows });
		await until(() => assert.equal(inDay(monday).filter((each) => each !== "now").length, 2));
		const line = one(`[data-automations-day="${monday}"] [data-automations-many]`)!;
		assert.match(line.textContent!, /every 30 min.*Site check.*8 done, 1 failed/);
		await page.user.click(line);
		await until(() => assert.equal(piece(), `runs/on-${monday}/of-${SITE.automation}`));
		await until(() => assert.equal(all("[data-run]").length, 9));
		await page.user.click(one('[data-automations-filter="date"]')!);
		await until(() => assert.equal(piece(), `runs/of-${SITE.automation}`));
	});

	it("never puts a failed run behind “more” in the month, and shows a line for many there too", async () => {
		const automations = Array.from({ length: 6 }, (_, i) => listed(`Job ${i}`));
		const rows = [
			...automations.map((of, i) => ran(of, on(monday, 1 + i), i === 5 ? { outcome: "failed", line: "" } : {})),
			...Array.from({ length: 8 }, (_, i) => ran(SITE, on(monday, 1) + i * 60_000)),
		];
		await open([...automations, SITE], { rows, at: { tab: "calendar", view: "month" } });
		const box = `[data-automations-day="${monday}"]`;
		await until(() => assert.equal(all(`${box} [data-automation-run]`).length, 3));
		assert.equal(all(`${box} [data-automations-many]`).length, 1);
		assert.equal(all(`${box} [data-automation-run="failed"]`).length, 1);
		assert.equal(one(`${box} [data-automations-left]`)!.dataset.automationsLeft, "4");
		await press(`${box} [data-automations-left]`);
		await until(() => assert.equal(piece(), monday === today ? "" : `calendar/week/${monday}`));
	});

	it("says what a planned time will do, and runs it now for one who may", async () => {
		const later = daysOn(monday, 7);
		const seed = { at: { tab: "calendar", view: "week", date: later } } as const;
		await open([BRIEFING], seed);
		own.planned([{ automation: BRIEFING.automation, at: on(later, 9) as EpochMs }]);
		await press("[data-automation-run=planned]");
		await page.screen.findByText("Tell me what matters today.");
		page.screen.getByText("Goes on in the same session.");
		await press("[data-automations-peek-run]");
		await until(() => assert.deepEqual(calls, [`run ${BRIEFING.automation}`]));
		await until(() => assert.ok(one("[data-automations-peek]") === null, "closed"));
		assert.equal(all("[data-automation-run=planned]").length, 1);
		await page.close(context);
		await open([{ ...BRIEFING, mayEdit: false }], { ...seed, ticks: ["read"] });
		own.planned([{ automation: BRIEFING.automation, at: on(later, 9) as EpochMs }]);
		await press("[data-automation-run=planned]");
		await page.screen.findByText("Tell me what matters today.");
		assert.ok(one("[data-automations-peek-run]") === null, "nothing to run it with");
	});

	it("says of a late run what it was planned for, and nothing of a missing session while one starts", async () => {
		const due = on(monday, 0.5);
		const late = ran(BRIEFING, due + HOUR / 4, {
			dueAt: due as EpochMs,
			outcome: "starting",
			line: "",
			session: "" as SessionId,
		});
		await open([BRIEFING], { rows: [late] });
		await until(() =>
			assert.match(one(`[data-automations-day="${monday}"] [data-run]`)?.textContent ?? "", /planned for 00:30/),
		);
		await press(`[data-automations-day="${monday}"] [data-run]`);
		await until(() => assert.ok(one("[data-automations-peek]") !== null));
		assert.ok(page.screen.queryByText(/no session to open/) === null);
	});

	it("says that nothing starts while all are paused, with the planned times still there", async () => {
		await open([BRIEFING]);
		own.planned([{ automation: BRIEFING.automation, at: (Date.now() + DAY / 24) as EpochMs }]);
		own.paused.set(true);
		await page.screen.findByText(/All automations are paused/);
	});

	it("is a strip of days with a list under it on a narrow page", async () => {
		const tuesday = daysOn(monday, 1);
		const rows = [
			ran(BRIEFING, on(monday, 9), { line: "On Monday" }),
			ran(BRIEFING, on(tuesday, 9), { outcome: "failed", error: "Broken", line: "" }),
		];
		await open([BRIEFING], { rows, width: 390 });
		await until(() => assert.equal(all("button[data-automations-day]").length, 7));
		await until(() => assert.ok(one(`[data-automations-day="${tuesday}"] [data-outcome="failed"]`) !== null));
		await press(`button[data-automations-day="${tuesday}"]`);
		await page.screen.findByText(/Broken/);
		await press(`button[data-automations-day="${monday}"]`);
		await page.screen.findByText("On Monday");
	});
});

describe("the log", () => {
	it("filters, keeps the filters in the address, and says when nothing fits", async () => {
		const rows = [
			ran(BRIEFING, on(monday, 0), { line: "Fine" }),
			ran(REVIEW, on(monday, 0.5), { outcome: "failed", error: "Broken", line: "", summary: "Pull request 4" }),
			ran(REVIEW, on(monday, 0.6), { outcome: "refused", line: "", session: "" as SessionId }),
		];
		await open([BRIEFING, REVIEW], { rows, at: { tab: "runs", filter: {} } });
		await until(() => assert.equal(all("[data-run]").length, 3));
		const chips = () => all("[data-automations-filter]").map((chip) => chip.textContent);
		assert.deepEqual(chips(), ["All", "Failed 1", "Didn't run 1"]);
		await press('[data-automations-filter="failed"]');
		await page.screen.findByText(/Broken/);
		await until(() => assert.deepEqual([all("[data-run]").length, piece()], [1, "runs/failed"]));
		await page.user.click(page.screen.getByRole("combobox", { name: "Automation" }));
		await page.user.click(await page.screen.findByRole("option", { name: "Briefing" }));
		await page.screen.findByText("No runs like this.");
		assert.equal(piece(), `runs/failed/of-${BRIEFING.automation}`);
		assert.deepEqual(page.errors, []);
	});

	it("shows a new run at the top by itself, a line for many opened in place, and more when asked", async () => {
		const start = on(daysOn(today, -40), 9);
		const rows = Array.from({ length: 60 }, (_, i) => ran(BRIEFING, start - i * DAY, { line: `Day ${i}` }));
		await open([BRIEFING, SITE], { rows, at: { tab: "runs", filter: {} } });
		await until(() => assert.equal(all("[data-run]").length, 50));
		const seen: number[] = [];
		const watch = new MutationObserver(() => seen.push(all("[data-run]").length));
		watch.observe(document.body, { childList: true, subtree: true });
		await press("[data-automations-more]");
		await until(() => assert.equal(all("[data-run]").length, 60));
		watch.disconnect();
		assert.ok(
			seen.every((count) => count >= 50),
			"what was there stays while more is on its way",
		);
		assert.deepEqual(own.asked.filter(({ method }) => method === "runs").at(-1)!.args, { filter: {}, after: "50" });
		const many = Array.from({ length: 7 }, (_, i) => ran(SITE, on(daysOn(today, -1), 1) + i * 60_000));
		own.runs([...rows, ...many]);
		await press("[data-automations-many]");
		await until(() =>
			assert.equal(all("[data-run]").filter((row) => row.closest("[data-inner]") !== null).length, 7),
		);
		own.runs([ran(BRIEFING, Date.now(), { line: "Brand new" }), ...rows, ...many]);
		await page.screen.findByText("Brand new");
		assert.match(all("[data-run]")[0]!.textContent!, /Brand new/);
	});

	it("leads to a run's message, asks for one it doesn't know, and says why one has none", async () => {
		const rows = [
			ran(BRIEFING, on(monday, 0.1), { line: "Known", entry: 42, session: ids.session("known") }),
			ran(BRIEFING, on(monday, 0.2), {
				outcome: "started",
				line: "",
				entry: 0,
				conversation: "",
				session: ids.session("old"),
			}),
			ran(BRIEFING, on(monday, 0.3), { outcome: "skipped", reason: "missed", line: "", session: "" as SessionId }),
		];
		await open([BRIEFING], { rows, at: { tab: "runs", filter: {} } });
		await until(() => assert.equal(all("[data-run]").length, 3));
		assert.match(
			one<HTMLAnchorElement>("[data-automation-run=done]")!.href,
			/known\/-\/~c\/1\/~entry\/42\?app=pi\.coding\.app$/,
		);
		await press("[data-automation-run=skipped]");
		await page.screen.findByText("Nothing ran, so there is no session to open.");
		page.screen.getAllByText(/its time had passed too long ago/);
		await page.user.keyboard("{Escape}");
		own.answers.place = { session: ids.session("old"), conversation: "1", entry: 7 };
		await press("[data-automation-run=started]");
		await until(() => assert.match(location.pathname, /old\/-\/~c\/1\/~entry\/7$/));
		assert.deepEqual(own.asked.at(-1)!.args, { automation: BRIEFING.automation, run: rows[1]!.run });
	});

	it("opens the session as usual where a run's message can't be said", async () => {
		const rows = [
			ran(BRIEFING, on(monday, 0.1), { outcome: "waiting", line: "", entry: 0, session: ids.session("busy") }),
		];
		await open([BRIEFING], { rows, at: { tab: "runs", filter: {} } });
		own.answers.place = null;
		await press("[data-automation-run=waiting]");
		await until(() => assert.match(location.pathname, /busy$/));
	});
});

describe("the head", () => {
	it("says what failed since yesterday and what is next, also after midnight, and leads to the failures", async () => {
		const rows = [ran(BRIEFING, Date.now() - 9 * HOUR, { outcome: "failed", line: "" })];
		await open([BRIEFING], { rows });
		own.answers.summary = { next: { automation: BRIEFING.automation, at: on(daysOn(today, 1), 9) as EpochMs } };
		own.runs(rows);
		await page.screen.findByText("Next: Briefing, tomorrow 09:00");
		await press("[data-automations-failed]");
		await until(() => assert.equal(piece(), "runs/failed"));
	});

	it("says nothing of failures when there are none, nor of a next one when nothing is planned", async () => {
		await open([SITE], {
			rows: [ran(SITE, Date.now() - 1_000), ran(SITE, Date.now() - 30 * HOUR, { outcome: "failed" })],
		});
		await until(() => assert.ok(own.asked.length > 0));
		await until(() =>
			assert.ok(one("[data-automations-failed]") === null && one("[data-automations-next]") === null),
		);
	});
});

describe("the list", () => {
	it("shows how the last runs went, switches one, pauses all, and offers the import and a new one", async () => {
		const rows = Array.from({ length: 14 }, (_, i) =>
			ran(BRIEFING, Date.now() - (i + 1) * DAY, i === 2 ? { outcome: "failed" } : {}),
		);
		await open([BRIEFING, REVIEW], { rows, at: { tab: "all" } });
		await until(() => assert.equal(one("[data-automation-bars]")!.dataset.automationBars!.split(" ").length, 12));
		assert.equal(one("[data-automation-bars]")!.getAttribute("aria-label"), "Last 12 runs: 11 done, 1 failed");
		page.screen.getByText(/Every day at 09:00/);
		await until(() => assert.ok(!one<HTMLElement>("[data-automation-row-switch]")!.hasAttribute("data-disabled")));
		await press("[data-automation-row-switch]");
		await until(() => assert.deepEqual(calls, [`switch ${BRIEFING.automation} false`]));
		await press("[data-automations-pause] [role=switch], [data-automations-pause][role=switch]");
		await page.screen.findByText(/All automations are paused/);
		await press("[data-automations-import]");
		await page.screen.findByText("Import from ohmydsh", { selector: "h1, h2, h3" });
		assert.ok(one("[data-automation-new]") !== null);
	});

	it("says in every tab how to make the first one", async () => {
		for (const at of [{ tab: "calendar", view: "week" }, { tab: "runs", filter: {} }, { tab: "all" }] as Place[]) {
			await open([], { at });
			await page.screen.findByText("No automations yet");
			if (at.tab !== "all") await page.close(context);
		}
	});
});

describe("where it is", () => {
	it("sends the app's old address on, and an automation's to its own page", async () => {
		await open([BRIEFING], { address: `/?app=${AutomationsApp}` });
		await until(() => assert.match(location.href, new RegExp(`/t/${switches}\\?app=pi\\.coding\\.app$`)));
		assert.equal(all("[data-automations-rail]").length, 1);
		assert.ok(all("[data-automations-own-row]").length <= 1);
	});

	it("is still a page for someone who can't see the top of this Pi", async () => {
		await open([BRIEFING], { address: `/?app=${AutomationsApp}`, top: false });
		assert.equal(new URL(location.href).searchParams.get("app"), AutomationsApp);
		await press("[data-automations-tab=runs]");
		await until(() => assert.ok(one("[data-automations-page=runs]") !== null));
	});

	it("reads back every address it writes, and refuses others", () => {
		const places: Place[] = [
			{ tab: "calendar", view: "week" },
			{ tab: "calendar", view: "week", date: "2027-01-04" },
			{ tab: "calendar", view: "month", date: "2027-01-04" },
			{ tab: "runs", filter: {} },
			{
				tab: "runs",
				filter: { outcome: "failed", from: "hand", date: "2026-12-22", automation: BRIEFING.automation },
			},
			{ tab: "all" },
		];
		for (const place of places)
			assert.deepEqual(pageRoute.format(pageRoute.parse(pageRoute.format(place))!.value), pageRoute.format(place));
		for (const bad of [
			["x"],
			["runs", "by-magic"],
			["runs", "on-2026-13-01"],
			["calendar"],
			["calendar", "week", "soon"],
			["all", "more"],
		])
			assert.equal(pageRoute.parse(bad), undefined, bad.join("/"));
	});
});
