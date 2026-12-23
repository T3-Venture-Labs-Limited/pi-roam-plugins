// A Content page on page stand-ins: no server, no accounts. Elements are found by their data-content-* attributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import {
	type ContentSettings,
	type Decided,
	type Desk,
	type Idea,
	type IdeaRow,
	OwnContent,
	type Placed,
} from "../content/own.ts";
import { messages } from "../messages.ts";
import { Content } from "../page/content/content.tsx";
import { type ContentTab, ContentTabs } from "../page/typed.ts";

const t = messages.in(undefined);
const PHONE = { width: 390, height: 844, phone: true } as const;
const DONE: Decided = { kind: "done", why: "" };

function idea(id: string, more: Partial<Idea> = {}): Idea {
	return {
		id,
		day: "2026-12-23",
		topic: `Topic ${id}`,
		pillar: "Data",
		why: `Why ${id}`,
		sources: [{ title: "The report", url: "https://news.example/1" }],
		visual: "Two bars",
		check: "",
		x: [`${id} on X`],
		linkedin: `${id} on LinkedIn`,
		comment: "",
		state: "proposed",
		step: "none",
		reason: "",
		edited: false,
		picture: "",
		alt: "",
		link: "",
		problem: "",
		undo: false,
		...more,
	};
}

const markOf = (of: Idea) => JSON.stringify(of);
const TAB = { proposed: "review", approved: "drafts", rejected: "rejected", expired: "rejected" } as const;
const NOWHERE = { planned: 0 as never, failed: false, edited: 0 as never };
const rowOf = (of: Idea): IdeaRow => ({
	...NOWHERE,
	x: of.x.length > 0,
	linkedin: of.linkedin !== "",
	tab: of.step === "stuck" ? "review" : TAB[of.state],
	id: of.id,
	mark: markOf(of),
	day: of.day,
	topic: of.topic,
	pillar: of.pillar,
	state: of.state,
	step: of.step,
	problem: of.problem !== "",
});

/** A post that is only in Typefully. */
const post = (id: string, more: Partial<IdeaRow> = {}, words: Partial<Placed> = {}) => ({
	row: {
		...rowOf(idea(id, { state: "approved", step: "saved" })),
		mark: id,
		day: "",
		pillar: "",
		...more,
	} satisfies IdeaRow,
	post: {
		id,
		topic: `Topic ${id}`,
		pillar: "",
		x: [`${id} there`],
		linkedin: "",
		pictures: 0,
		link: "https://typefully.com/?d=7",
		problem: "",
		...words,
	} satisfies Placed,
});

const NO_DESK: Desk = {
	last: 0 as never,
	next: 0 as never,
	working: "",
	begins: 0 as never,
	problem: "",
	model: "",
	learned: [],
};
const SETTINGS: ContentSettings = { on: true, time: "09:00", weekdays: false, model: null };

type Seed = {
	readonly owner?: boolean;
	readonly ideas?: readonly Idea[];
	readonly posts?: readonly ReturnType<typeof post>[];
	readonly typefully?: { readonly at?: never; readonly problem?: string };
	readonly desk?: Partial<Desk>;
	readonly at?: string;
	readonly viewport?: PageStandInsOptions["viewport"];
};

function Routed({ at = "" }: { readonly at?: string }) {
	const [value, setValue] = useState(at);
	return <Content route={{ value, go: setValue, replace: setValue }} side="personal" />;
}

/** The page as it is when an update came while it was open: it remembers a tab that isn't there any more. */
function Older() {
	const [tab, setTab] = usePageSlot(ContentTabs, "personal");
	useEffect(() => setTab("now" as ContentTab), [setTab]);
	return (tab as string) === "now" ? <Routed /> : null;
}

async function open(
	{ owner = true, ideas = [], posts = [], typefully = {}, desk = {}, at, viewport }: Seed = {},
	node?: React.ReactNode,
) {
	let now = ideas;
	const state = {
		rows: standInValue<IdeaRow[]>([]),
		typefully: standInValue({ at: 0 as never, problem: "", ...typefully }),
		open: standInValue<number>(0),
		desk: standInValue<Desk>({ ...NO_DESK, ...desk }),
		settings: standInValue<ContentSettings>(SETTINGS),
	};
	const set = (next: readonly Idea[]) => {
		now = next;
		state.rows.set([...now.map(rowOf), ...posts.map(({ row }) => row)]);
		state.open.set(now.filter((each) => each.state === "proposed").length);
	};
	set(now);
	const change = (id: string, more: Partial<Idea>) =>
		set(now.map((each) => (each.id === id ? { ...each, ...more } : each)));
	const calls: { method: string; args: unknown }[] = [];
	const answers: Record<string, (args: never) => unknown> = {};
	const call = async <T,>(method: string, args: unknown, usual: () => T): Promise<T> => {
		calls.push({ method, args: args === undefined ? undefined : structuredClone(args) });
		const mine = answers[method];
		return mine === undefined ? usual() : ((await mine(args as never)) as T);
	};
	const own: StandIn = {
		serve: (host) =>
			host.serve(
				OwnContent,
				(_params, _principal, _admitted, self) => ({
					rows: state.rows.watch(self),
					typefully: state.typefully.watch(self),
					open: state.open.watch(self),
					desk: state.desk.watch(self),
					settings: state.settings.watch(self),
					read: async ({ id }) => {
						const found = now.find((each) => each.id === id);
						if (found !== undefined) return { mark: markOf(found), idea: found, post: null };
						const there = posts.find(({ post }) => post.id === id);
						return there === undefined ? null : { mark: there.row.mark, idea: null, post: there.post };
					},
					look: async (args) => call("look", args, () => null),
					picture: async (args) => call("picture", args, () => new Uint8Array([1, 2, 3])),
					approve: async (args) =>
						call("approve", args, () => {
							change(args.id, {
								state: "approved",
								step: "waits",
								undo: true,
								x: args.x,
								linkedin: args.linkedin,
							});
							return DONE;
						}),
					reject: async (args) =>
						call("reject", args, () => {
							change(args.id, { state: "rejected", reason: args.reason, undo: true });
							return DONE;
						}),
					undo: async (args) =>
						call("undo", args, () => {
							change(args.id, { ...idea(args.id) });
							return DONE;
						}),
					begin: async () => call("begin", undefined, () => null),
					redraw: async (args) =>
						call("redraw", args, () => {
							change(args.id, { step: "waits" });
							return DONE;
						}),
					goOn: async (args) => call("goOn", args, () => DONE),
					forget: async (args) => call("forget", args, () => DONE),
					write: async () => call("write", undefined, () => DONE),
					choose: async (args) =>
						call("choose", args, () => {
							state.settings.set(args);
							return null;
						}),
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			serve: [own],
			allowWarnings: "checked after each case",
			...(viewport ? { viewport } : {}),
		},
		context,
	);
	page.render(node ?? <Routed {...(at === undefined ? {} : { at })} />);
	world = {
		page,
		answers,
		set,
		change,
		desk: (more: Partial<Desk>) => state.desk.set({ ...state.desk.value, ...more }),
		made: (method: string) => calls.filter((each) => each.method === method).map(({ args }) => args),
	};
	return world;
}

type World = {
	readonly page: Awaited<ReturnType<typeof pageStandIns>>;
	readonly answers: Record<string, (args: never) => unknown>;
	set(next: readonly Idea[]): void;
	change(id: string, more: Partial<Idea>): void;
	desk(more: Partial<Desk>): void;
	made(method: string): unknown[];
};
let world: World | undefined;
afterEach(async () => {
	const errors = world?.page.errors ?? [];
	const warnings = world?.page.warnings ?? [];
	await world?.page.close(context);
	world = undefined;
	assert.deepEqual(errors, []);
	assert.deepEqual(warnings, []);
});

const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
/** Never hand an element to `assert.equal`: a failure would print the whole page, gigabytes of it. */
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const shown = () => one("[data-content-idea]")?.getAttribute("data-content-idea");
const rows = () => all("[data-content-row]").map((row) => row.getAttribute("data-content-row"));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(check: () => void): Promise<void> {
	const end = Date.now() + 3_000;
	for (;;) {
		try {
			check();
			return;
		} catch (error) {
			if (Date.now() > end) throw error;
			await sleep(5);
		}
	}
}
async function found<E extends HTMLElement = HTMLElement>(selector: string): Promise<E> {
	await until(() => assert.ok(one(selector) !== null, `nothing matches ${selector}`));
	return one<E>(selector)!;
}
const press = async (selector: string) => world!.page.user.click(await found(selector));
const paste = async (selector: string, words: string) => {
	const field = await found<HTMLTextAreaElement>(selector);
	await world!.page.user.clear(field);
	await world!.page.user.click(field);
	if (words !== "") await world!.page.user.paste(words);
};
const disabled = (selector: string) => {
	const element = one<HTMLButtonElement>(selector)!;
	return element.disabled || element.getAttribute("aria-disabled") === "true" || element.hasAttribute("data-disabled");
};
const untilShown = (id: string) => until(() => assert.equal(shown(), id));

describe("the ideas", () => {
	it("show as they will look, with what he has to know", async () => {
		await open({
			ideas: [
				idea("a", {
					x: ["first post", "second post"],
					check: "The 40% is right",
					comment: "Link: https://news.example/1",
				}),
				idea("b"),
			],
		});
		await untilShown("a");
		assert.deepEqual(rows(), ["a", "b"]);
		assert.match(textOf("[data-content-x]"), new RegExp(t("onXThread", "2")));
		assert.match(textOf("[data-content-x]"), /first post.*10 of 280.*second post.*11 of 280/);
		assert.match(textOf("[data-content-linkedin]"), /a on LinkedIn/);
		assert.equal(textOf("[data-content-check]"), t("yourCheck", "The 40% is right"));
		assert.equal(one<HTMLAnchorElement>("[data-content-idea] li a")!.href, "https://news.example/1");
		assert.equal(textOf('[data-content-tab="review"]').trim(), `${t("tabReview")} 2`);
	});

	it("say when one isn't for a platform, and never link to anything but the web", async () => {
		await open({
			ideas: [idea("a", { x: [], sources: [{ title: "Bad", url: "javascript:alert(1)" }] })],
		});
		await untilShown("a");
		assert.match(textOf("[data-content-x]"), new RegExp(t("notOnX")));
		assert.ok(one("[data-content-idea] li a") === null);
	});

	it("show strangers' words as text", async () => {
		const bad = '<img src="https://evil.example/x.png"><script>1</script>';
		await open({ ideas: [idea("a", { topic: bad, x: [bad], linkedin: bad, why: bad, visual: bad, check: bad })] });
		await untilShown("a");
		assert.ok(textOf("[data-content-x]").includes(bad));
		assert.equal(all("[data-content] :is(img, script, iframe)").length, 0);
	});

	it("are written when he asks, and the page says what happens or went wrong", async () => {
		const w = await open();
		await found("[data-content-empty]");
		await press("[data-content-empty] [data-content-write]");
		await until(() => assert.equal(w.made("write").length, 1));
		w.desk({ working: "ideas" });
		await until(() => assert.equal(textOf('[data-content-work="ideas"]'), t("ideasUnderWay")));
		assert.ok(disabled("[data-content-write-now]"));
		w.desk({ working: "", problem: "The Playbook isn't there" });
		await until(() => assert.match(textOf('[data-content-work="problem"]'), /The Playbook isn't there/));
		await press("[data-content-work-go]");
		await until(() => assert.equal(w.made("write").length, 2));
	});

	it("aren't there for anyone else", async () => {
		await open({ owner: false, ideas: [idea("a")] });
		await until(() => assert.equal(textOf("[data-content-refused]"), t("contentNotYours")));
		assert.ok(!document.body.textContent!.includes("Topic a"));
	});
});

describe("deciding", () => {
	it("goes from one to the next, and takes one back", async () => {
		const w = await open({ ideas: [idea("a"), idea("b"), idea("c")] });
		await untilShown("a");
		await press("[data-content-approve]");
		await until(() => assert.deepEqual(w.made("approve"), [{ id: "a", x: ["a on X"], linkedin: "a on LinkedIn" }]));
		await untilShown("b");
		await until(() => assert.equal(document.activeElement?.textContent, "Topic b"));
		assert.deepEqual(rows(), ["b", "c"], "a went to the drafts");
		await press("[data-content-said-undo]");
		await until(() => assert.deepEqual(w.made("undo"), [{ id: "a" }]));
		assert.equal(shown(), "b");
	});

	it("two quick presses approve one idea, not two", async () => {
		const w = await open({ ideas: [idea("a"), idea("b")] });
		await untilShown("a");
		await press("[data-content-approve]");
		await untilShown("b");
		await press("[data-content-approve]");
		await sleep(60);
		assert.equal(w.made("approve").length, 1);
	});

	it("gives his changes and his reason back with the button below an idea too", async () => {
		await open({
			at: "a",
			ideas: [
				idea("a", {
					state: "approved",
					step: "waits",
					undo: true,
					edited: true,
					x: ["mine"],
					linkedin: "mine too",
				}),
				idea("b", { state: "rejected", undo: true, reason: "Old news" }),
			],
		});
		await untilShown("a");
		await press("[data-content-undo]");
		await until(() => assert.equal(one<HTMLTextAreaElement>('[data-content-edit-x="0"]')?.value, "mine"));
		await press('[data-content-tab="rejected"]');
		await untilShown("b");
		await press("[data-content-undo]");
		await press("[data-content-reject]");
		await until(() => assert.equal(one<HTMLTextAreaElement>("[data-content-reason]")?.value, "Old news"));
	});

	it("shows a new rule, and takes it out", async () => {
		const w = await open({ ideas: [idea("a")], desk: { learned: ["No prices."] } });
		await until(() => assert.match(textOf('[data-content-work="learned"]'), /No prices\./));
		await press("[data-content-work-go]");
		await until(() => assert.deepEqual(w.made("forget"), [{ rule: "No prices." }]));
	});

	it("stays at the last one once all are decided", async () => {
		await open({ ideas: [idea("a"), idea("b", { state: "rejected" })] });
		await untilShown("a");
		await press("[data-content-approve]");
		await until(() => assert.equal(textOf("[data-content-step]"), t("stepWaits")));
		assert.equal(shown(), "a");
	});

	it("rejects with his words, a quick one, or none", async () => {
		const w = await open({ ideas: [idea("a"), idea("b"), idea("c")] });
		await press("[data-content-reject]");
		await paste("[data-content-reason]", "Old news");
		await press('[data-content-quick="reasonBasic"]');
		await press("[data-content-reject-now]");
		await untilShown("b");
		await press("[data-content-reject]");
		assert.equal(one<HTMLTextAreaElement>("[data-content-reason]")!.value, "");
		await press("[data-content-reject-now]");
		await untilShown("c");
		assert.deepEqual(w.made("reject"), [
			{ id: "a", reason: "Old news. Too basic" },
			{ id: "b", reason: "" },
		]);
	});

	it("keeps his changes while he looks at another idea, and approves them exactly", async () => {
		const w = await open({ ideas: [idea("a"), idea("b")] });
		await untilShown("a");
		await press("[data-content-edit]");
		await paste('[data-content-edit-x="0"]', "mine 😀");
		assert.match(textOf("[data-content-length]"), /^7 of 280$/);
		await press("[data-content-add-post]");
		await paste('[data-content-edit-x="1"]', "second");
		await press("[data-content-add-post]");
		await press('[data-content-row="b"]');
		await untilShown("b");
		assert.ok(one("[data-content-fields]") === null);
		await press('[data-content-row="a"]');
		await untilShown("a");
		assert.equal(one<HTMLTextAreaElement>('[data-content-edit-x="1"]')!.value, "second");
		await press("[data-content-approve]");
		await until(() =>
			assert.deepEqual(w.made("approve"), [{ id: "a", x: ["mine 😀", "second"], linkedin: "a on LinkedIn" }]),
		);
	});

	it("doesn't approve what is too long or empty, and says how long it is", async () => {
		await open({ ideas: [idea("a")] });
		await press("[data-content-edit]");
		await paste('[data-content-edit-x="0"]', "a".repeat(281));
		await until(() => assert.ok(disabled("[data-content-approve]")));
		assert.equal(textOf("[data-content-length]"), "281 of 280");
		await paste('[data-content-edit-x="0"]', "");
		await until(() => assert.ok(!disabled("[data-content-approve]"), "LinkedIn alone is fine"));
		await paste("[data-content-edit-linkedin]", " ");
		await until(() => assert.ok(disabled("[data-content-approve]")));
		await press("[data-content-cancel]");
		await until(() => assert.match(textOf("[data-content-x]"), /a on X/));
	});

	it("keeps his words when it didn't work, and says why", async () => {
		const w = await open({ ideas: [idea("a")] });
		await press("[data-content-edit]");
		await paste('[data-content-edit-x="0"]', "mine");
		w.answers.approve = () => ({ kind: "changed", why: "" });
		await press("[data-content-approve]");
		await until(() => assert.equal(textOf("[data-content-said]"), t("saidIdeaChanged")));
		assert.equal(one<HTMLTextAreaElement>('[data-content-edit-x="0"]')!.value, "mine");
	});

	it("still takes one he didn't answer in time", async () => {
		const w = await open({ ideas: [idea("old", { state: "expired" })] });
		await press('[data-content-tab="rejected"]');
		await untilShown("old");
		assert.match(textOf("[data-content-idea]"), new RegExp(t("isExpired").slice(0, 20)));
		await press("[data-content-approve]");
		await until(() => assert.equal(w.made("approve").length, 1));
	});
});

describe("the tabs", () => {
	const soon = Date.parse("2027-01-13T14:00:00Z") as never;
	const tab = (name: string) => press(`[data-content-tab="${name}"]`);
	const seed = {
		ideas: [
			idea("new"),
			idea("mine", { state: "approved", step: "saved", link: "https://typefully.com/?d=5" }),
			idea("no", { state: "rejected", reason: "Dull" }),
		],
		posts: [
			post("t7", { tab: "drafts", edited: Date.parse("2026-11-23T12:00:00Z") as never }),
			post("t8", { tab: "scheduled", planned: soon }, { x: ["first", "second"], pictures: 1 }),
			post("t9", { tab: "scheduled", planned: soon, failed: true }),
		],
	} satisfies Seed;

	it("have what he reviews, the drafts, what is scheduled and what he rejected, with their numbers", async () => {
		const w = await open(seed);
		await untilShown("new");
		assert.deepEqual(rows(), ["new"]);
		assert.deepEqual(w.made("look")[0], { now: false });
		assert.deepEqual(
			all("[data-content-tab]").map((each) => each.textContent?.trim()),
			["To review 1", "Drafts 2", "Scheduled 2", "Rejected"],
		);
		await tab("drafts");
		await until(() => assert.deepEqual(rows(), ["mine", "t7"]));
		assert.match(textOf('[data-content-row="t7"]'), /X, LinkedIn, changed .*Nov/);
		await tab("rejected");
		await untilShown("no");
		assert.match(textOf("[data-content-idea]"), /Dull/);
	});

	it("show a post from Typefully with its words, its time and the way there", async () => {
		await open(seed);
		await tab("scheduled");
		await until(() => assert.deepEqual(rows(), ["t8", "t9"]));
		await until(() => assert.match(textOf('[data-content-post="t8"] [data-content-x]'), /first.*second/));
		assert.match(textOf('[data-content-row="t8"]'), /Jan.*X, LinkedIn/);
		assert.match(textOf("[data-content-planned]"), /posts it on .*Jan/);
		assert.equal(textOf("[data-content-pictures]"), t("postPictures", "1", true));
		assert.equal(one<HTMLAnchorElement>("a[data-content-link]")!.href, "https://typefully.com/?d=7");
		assert.ok(one("[data-content-approve]") === null);
		await press('[data-content-row="t9"]');
		await until(() => assert.equal(textOf("[data-content-planned]"), t("postFailed")));
		assert.match(textOf('[data-content-row="t9"]'), new RegExp(t("markFailed")));
	});

	it("open at the first one when the page remembers a tab of an older version", async () => {
		await open(seed, <Older />);
		await untilShown("new");
		assert.equal(one('[data-content-tab="review"]')?.getAttribute("aria-selected"), "true");
	});

	it("say when Typefully can't be read, with a way to try again", async () => {
		const w = await open({ ...seed, typefully: { problem: "No network" } });
		await untilShown("new");
		assert.ok(one("[data-content-typefully]") === null, "not where it doesn't matter");
		await tab("scheduled");
		await until(() => assert.match(textOf("[data-content-typefully]"), /No network/));
		await press("[data-content-look]");
		await until(() => assert.deepEqual(w.made("look").at(-1), { now: true }));
	});

	it("say why the words of a post can't be shown, and what an empty one is for", async () => {
		await open({ posts: [post("t7", { tab: "drafts" }, { x: [], problem: "No network" })] });
		await until(() => assert.match(textOf("[data-content-empty]"), new RegExp(t("emptyIdeas"))));
		await tab("scheduled");
		await until(() => assert.match(textOf("[data-content-empty]"), new RegExp(t("emptyScheduled"))));
		await tab("drafts");
		await until(() => assert.match(textOf("[data-content-post]"), /No network/));
	});
});

describe("after his decision", () => {
	/** The page at idea `a`, wherever it stands. */
	const at = "a";
	const approved = (more: Partial<Idea>) => idea("a", { state: "approved", ...more });

	it("follows an idea to its draft, with the picture in both posts", async () => {
		const w = await open({ at, ideas: [approved({ step: "waits", undo: true })] });
		await until(() => assert.equal(textOf("[data-content-step]"), t("stepWaits")));
		w.change("a", { step: "drawing", undo: false });
		await until(() => assert.equal(textOf("[data-content-step]"), t("stepDrawing")));
		assert.ok(one("[data-content-undo]") === null);
		w.change("a", { step: "saving", picture: "p1", alt: "Two bars" });
		await until(() => assert.equal(all('[data-content-idea] img[alt="Two bars"]').length, 2));
		assert.deepEqual(w.made("picture"), [{ id: "a", picture: "p1" }]);
		w.change("a", { step: "saved", link: "https://typefully.com/?d=5&a=100001" });
		await until(() =>
			assert.equal(one<HTMLAnchorElement>("a[data-content-link]")!.href, "https://typefully.com/?d=5&a=100001"),
		);
	});

	it("asks for another picture in his words", async () => {
		const w = await open({
			at,
			ideas: [approved({ step: "saved", link: "https://typefully.com/?d=5", picture: "p1" })],
		});
		await press("[data-content-redraw]");
		await found("[data-content-wish]");
		assert.ok(disabled("[data-content-draw]"));
		await paste("[data-content-wish]", " A good and a bad one ");
		await press("[data-content-draw]");
		await until(() => assert.deepEqual(w.made("redraw"), [{ id: "a", wish: "A good and a bad one" }]));
	});

	it("says what went wrong, and goes on as he says", async () => {
		const w = await open({ at, ideas: [approved({ step: "stuck", problem: "No picture came." })] });
		await until(() => assert.match(textOf("[data-content-idea]"), /No picture came\./));
		assert.equal(textOf("[data-content-without]"), t("withoutPicture"));
		await press("[data-content-again]");
		await press("[data-content-without]");
		await until(() =>
			assert.deepEqual(w.made("goOn"), [
				{ id: "a", picture: true },
				{ id: "a", picture: false },
			]),
		);
		w.change("a", { link: "https://typefully.com/?d=5" });
		await until(() => assert.equal(textOf("[data-content-without]"), t("keepPicture")));
	});

	it("begins the work at once when he says so", async () => {
		const w = await open({ at, ideas: [approved({ step: "waits" })], desk: { begins: Date.now() as never } });
		await press('[data-content-work="begins"] button');
		await until(() => assert.equal(w.made("begin").length, 1));
	});
});

describe("the page", () => {
	it("opens an idea by its address, also an earlier one, and any other shows the list", async () => {
		await open({
			ideas: [idea("a"), idea("b"), idea("old", { state: "rejected", reason: "Dull" })],
			at: "old",
		});
		await untilShown("old");
		assert.match(textOf("[data-content-idea]"), /Dull/);
		await world!.page.close(context);
		await open({ ideas: [idea("a"), idea("b")], at: "nothing-like-it" });
		await untilShown("a");
	});

	it("is two screens on a phone", async () => {
		await open({ viewport: PHONE, ideas: [idea("a"), idea("b")] });
		await until(() => assert.deepEqual(rows(), ["a", "b"]));
		await sleep(60);
		assert.equal(shown(), undefined);
		await press('[data-content-row="b"]');
		await untilShown("b");
		assert.ok(one("[data-content]")!.hasAttribute("data-open"));
		await press("[data-content-approve]");
		await until(() => assert.equal(shown(), undefined));
		assert.match(textOf("nav [data-content-said]"), new RegExp(t("saidApproved")));
	});

	it("has its settings, and refuses a wrong time", async () => {
		const w = await open();
		await press("[data-content-settings]");
		await paste("[data-content-time]", "9.30, 10:00");
		await until(() => assert.ok(disabled("[data-content-save-time]")));
		await paste("[data-content-time]", "7.30");
		await press("[data-content-save-time]");
		await until(() => assert.deepEqual(w.made("choose"), [{ ...SETTINGS, time: "07:30" }]));
		const row = await found("[data-content-weekdays]");
		await w.page.user.click(
			row.matches('[role="switch"]') ? row : row.querySelector<HTMLElement>('[role="switch"]')!,
		);
		await until(() => assert.equal((w.made("choose").at(-1) as ContentSettings).weekdays, true));
	});
});
