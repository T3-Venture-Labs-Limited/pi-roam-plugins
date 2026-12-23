// An Inbox on page stand-ins: no server, no accounts. Elements are found by their data-inbox-* attributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { useState } from "react";
import type { Lesson } from "../lessons/forms.ts";
import { messages } from "../messages.ts";
import type { Outcome } from "../own.ts";
import { Inbox } from "../page/inbox.tsx";
import { Buttons, Count } from "../page/rail.tsx";
import { timesOf } from "../page/settings-sheet.tsx";
import type { Side } from "../sides.ts";
import { DONE, MINUTE, openWorld, PHONE, place, type Seed, talk, type World } from "./page-stand-ins.ts";

const t = messages.in(undefined);

/** `useAction` saying it dropped a second press that came before the button was drawn disabled. */
const PRESSED_TWICE = /run answered busy/;

let world: World | undefined;
let known: RegExp[] = [];
afterEach(async () => {
	const errors = world?.page.errors ?? [];
	const warnings = world?.page.warnings ?? [];
	await world?.close();
	world = undefined;
	const unknown = warnings.filter((line) => !known.some((each) => each.test(line)));
	known = [];
	assert.deepEqual(errors, []);
	assert.deepEqual(unknown, []);
});

/** The page with its open conversation kept here, as the address would keep it. */
function Routed({ side = "personal", at = "" }: { readonly side?: Side; readonly at?: string }) {
	const [value, setValue] = useState(at);
	return <Inbox route={{ value, go: setValue, replace: setValue }} side={side} />;
}

async function open(seed: Seed = {}, node: React.ReactNode = <Routed />): Promise<World> {
	world = await openWorld(seed);
	world.page.render(node);
	return world;
}

const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const rows = () => all("[data-inbox-row]").map((row) => row.getAttribute("data-inbox-row"));
/** Never hand an element to `assert.equal`: a failure would print the whole page, gigabytes of it. */
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const said = () => textOf("[data-inbox-said]");
const shown = () => one("[data-inbox-talk]")?.getAttribute("data-inbox-talk");

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Lets the page finish what it is doing. */
const settle = () => sleep(60);
/** Waits at most 3 s, so a wrong expectation fails with its own words and soon. */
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
/** A press right after the next one opened by itself is left out. */
const turned = () => sleep(450);
const reply = () => textOf("[data-inbox-reply]");
/** Writes `words` after what is in the reply box. */
const write = async (words: string) => {
	await press("[data-inbox-reply]");
	await world!.page.user.keyboard(words);
};
const paste = async (selector: string, words: string) => {
	const field = await found<HTMLInputElement>(selector);
	await world!.page.user.clear(field);
	await world!.page.user.click(field);
	await world!.page.user.paste(words);
};
const disabled = (selector: string) => {
	const element = one<HTMLButtonElement>(selector)!;
	return element.disabled || element.getAttribute("aria-disabled") === "true" || element.hasAttribute("data-disabled");
};
const openRow = (id: string) => press(`[data-inbox-row="${id}"]`);
const untilShown = (id: string) => until(() => assert.equal(shown(), id));
const tab = (name: string) => press(`[data-inbox-tab="${name}"]`);
const filter = (name: string) => press(`[data-inbox-filter="${name}"]`);

const nadia = (more = {}) =>
	talk("n", {
		group: "important",
		place: "desk@example.com",
		who: "Nadia",
		subject: "Offer",
		link: "https://mail.google.com/mail/u/0/#inbox/1",
		to: ["Nadia <nadia@x.test>"],
		cc: ["Tom <tom@x.test>"],
		reason: "A deadline",
		draft: "Hi Nadia",
		...more,
	});

describe("the number in the sidebar", () => {
	it("is how many wait for a reply, and goes with the last one", async () => {
		const w = await open(
			{ talks: [talk("a"), talk("b"), talk("s", { group: "skipped" }), talk("t", { group: "task" })] },
			<Count side="personal" />,
		);
		await until(() => assert.equal(textOf("[data-inbox-count]"), "2"));
		assert.equal(one("[data-inbox-count]")!.getAttribute("aria-label"), t("waiting", "2", false));
		w.set([]);
		await until(() => assert.ok(one("[data-inbox-count]") === null));
	});

	it("isn't there for anyone else, who gets no list either", async () => {
		await open(
			{ owner: false, talks: [talk("a")] },
			<>
				<Count side="personal" />
				<Routed />
			</>,
		);
		await until(() => assert.equal(textOf("[data-inbox-refused]"), t("notYours")));
		assert.ok(one("[data-inbox-count]") === null);
		assert.ok(!document.body.textContent!.includes("Who a"));
	});
});

describe("the buttons in the sidebar", () => {
	const shows = (thingsShown: string) => <Buttons model={{ thingsShown } as never} />;

	it("are there while the sidebar shows chats only, and not beside the rows in the folders", async () => {
		await open(
			{ talks: [talk("a")] },
			<>
				<div id="none">{shows("none")}</div>
				<div id="content">{shows("content")}</div>
			</>,
		);
		await until(() =>
			assert.deepEqual(
				all("#none [data-inbox-rail]").map((button) => button.textContent),
				[`${t("railPersonal")}1`, `${t("railCompany")}1`, t("railContentPersonal"), t("railContentCompany")],
			),
		);
		assert.equal(all("#content [data-inbox-rail]").length, 0);
	});

	it("aren't there for anyone else", async () => {
		await open({ owner: false }, shows("none"));
		await settle();
		assert.equal(all("[data-inbox-rail]").length, 0);
	});
});

describe("the list and the conversation", () => {
	it("opens the first one, reads the next ahead, and no other", async () => {
		const w = await open({ talks: [nadia(), talk("a"), talk("b"), talk("c")] });
		await untilShown("n");
		await settle();
		assert.deepEqual(w.made("read"), [{ talk: "n" }, { talk: "a" }]);
		assert.deepEqual(rows(), ["n", "a", "b", "c"]);
		assert.match(textOf('[data-inbox-row="n"]'), /Nadia.*Email, 1 h.*Important · Offer/);
		await openRow("b");
		await untilShown("b");
		await settle();
		assert.deepEqual(w.made("read").slice(2), [{ talk: "b" }, { talk: "c" }]);
	});

	it("shows who it is at once, before the conversation is read", async () => {
		const w = await open();
		let answer: (read: null) => void = () => {};
		w.answers.read = () =>
			new Promise<null>((done) => {
				answer = done;
			});
		w.set([talk("a")]);
		await found('[data-inbox-opening="a"]');
		assert.match(textOf('[data-inbox-opening="a"]'), /Who a/);
		answer(null);
	});

	it("says why a conversation can't be read, and shows the next one all the same", async () => {
		const w = await open();
		w.answers.read = ({ talk: id }: { talk: string }) => {
			if (id === "a") throw invalid("args", "The store is closed");
			return { mark: "x", talk: talk(id) };
		};
		w.set([talk("a"), talk("b")]);
		await until(() => assert.match(textOf("[data-inbox-opening]"), /The store is closed/));
		await openRow("b");
		await untilShown("b");
	});

	it("shows the messages, why it matters and who a mail goes to", async () => {
		await open({ talks: [nadia()] });
		await untilShown("n");
		assert.equal(textOf("[data-inbox-reason]"), "A deadline");
		assert.match(textOf("[data-inbox-to]"), /To Nadia <nadia@x\.test>\s*Cc Tom <tom@x\.test>/);
		assert.equal(one<HTMLAnchorElement>("a[data-inbox-mail]")!.href, "https://mail.google.com/mail/u/0/#inbox/1");
		assert.equal(reply(), "Hi Nadia");
	});

	it("goes through the lines with the arrow keys", async () => {
		await open({ talks: [talk("a"), talk("b"), talk("c")] });
		(await found('[data-inbox-row="a"]')).focus();
		await world!.page.user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}{Enter}");
		await untilShown("b");
	});

	it("keeps the open one when others come in above it", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		w.set([nadia(), ...w.talks()]);
		await until(() => assert.deepEqual(rows(), ["n", "a", "b"]));
		assert.equal(shown(), "a");
	});

	it("says that the open one was handled elsewhere, and goes on when he says", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		w.set([talk("b")]);
		await until(() => assert.match(textOf("[data-inbox-gone]"), new RegExp(t("handled").slice(0, 20))));
		await press("[data-inbox-gone] button");
		await untilShown("b");
	});

	it("reads the open one again when something of it changed", async () => {
		const w = await open({ talks: [talk("a", { draft: "" })] });
		await untilShown("a");
		w.change("a", { draft: "A new suggestion" });
		await until(() => assert.equal(reply(), "A new suggestion"));
	});
});

describe("a reply", () => {
	it("is saved as he changed it, and the next one opens", async () => {
		const w = await open({ talks: [talk("a"), talk("b"), talk("c")] });
		await openRow("b");
		await untilShown("b");
		await write(" and more");
		await until(() => assert.match(reply(), /and more/));
		const text = reply();
		await press("[data-inbox-save]");
		await until(() => assert.deepEqual(w.made("save"), [{ talk: "b", version: "b-v1", text }]));
		await untilShown("c");
		assert.equal(said(), t("saidSaved", "WhatsApp"));
		assert.deepEqual(rows(), ["a", "c"]);
	});

	it("keeps what he typed while a suggestion comes, and in another conversation", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await write("Mine. ");
		await until(() => assert.match(reply(), /Mine\./));
		const mine = reply();
		w.change("a", { draft: "Another suggestion" });
		await settle();
		assert.equal(reply(), mine);
		await openRow("b");
		await untilShown("b");
		assert.equal(reply(), "Draft for b");
		await openRow("a");
		await untilShown("a");
		assert.equal(reply(), mine);
	});

	it("stays with his words when it can't be saved, and says why", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await write("Mine. ");
		const mine = reply();
		const cases: [Outcome, string][] = [
			[{ kind: "failed", why: "Beeper is closed" }, t("saidFailed", "Beeper is closed")],
			[{ kind: "changed", why: "" }, t("saidChanged")],
			[{ kind: "occupied", why: "" }, t("saidOccupied")],
		];
		for (const [outcome, words] of cases) {
			w.answers.save = () => outcome;
			await press("[data-inbox-save]");
			await until(() => assert.equal(said(), words));
			assert.equal(shown(), "a");
			assert.equal(reply(), mine);
		}
	});

	it("goes on when he answered already", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		w.answers.save = () => {
			w.set([talk("b")]);
			return { kind: "answered", why: "" };
		};
		await press("[data-inbox-save]");
		await untilShown("b");
		assert.equal(said(), t("saidAnswered"));
	});

	it("that ends late leaves the conversation he moved on to alone, and says whose it was", async () => {
		const w = await open({ talks: [talk("a"), talk("b"), talk("c")] });
		await untilShown("a");
		let answer: (outcome: Outcome) => void = () => {};
		w.answers.save = () =>
			new Promise<Outcome>((done) => {
				answer = done;
			});
		await press("[data-inbox-save]");
		await openRow("c");
		await untilShown("c");
		await write("Half. ");
		answer({ kind: "failed", why: "Beeper is closed" });
		await until(() => assert.equal(said(), t("saidOf", "Who a", t("saidFailed", "Beeper is closed"))));
		assert.equal(shown(), "c");
		assert.match(reply(), /Half\./);
	});

	it("never flashes that it was handled while his own press takes it out", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		let answer: (outcome: Outcome) => void = () => {};
		w.answers.save = () =>
			new Promise<Outcome>((done) => {
				answer = done;
			});
		await press("[data-inbox-save]");
		w.set([talk("b")]);
		await settle();
		assert.ok(one("[data-inbox-gone]") === null);
		assert.equal(shown(), "a");
		answer(DONE);
		await untilShown("b");
	});

	it("is saved once when he presses twice", async () => {
		known = [PRESSED_TWICE];
		const w = await open({ talks: [talk("a")] });
		await untilShown("a");
		let answer: (outcome: Outcome) => void = () => {};
		w.answers.save = () =>
			new Promise<Outcome>((done) => {
				answer = done;
			});
		await press("[data-inbox-save]");
		one("[data-inbox-save]")?.click();
		await settle();
		answer(DONE);
		await settle();
		assert.equal(w.made("save").length, 1);
	});

	it("can't be saved empty, and says that a suggestion is on its way", async () => {
		await open({ talks: [talk("a", { draft: "", writing: true })] });
		await untilShown("a");
		assert.ok(disabled("[data-inbox-save]"));
		assert.ok(one("[data-inbox-reject]") === null);
		assert.match(textOf('[data-inbox-row="a"]'), new RegExp(t("writing")));
	});

	it("is rejected with a reason, and he stays to see the new one", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await press("[data-inbox-reject]");
		await press('[data-inbox-because="tone"]');
		await until(() => assert.deepEqual(w.made("redraft"), [{ talk: "a", version: "a-v1", why: "tone", words: "" }]));
		assert.equal(said(), t("saidRedraft"));
		assert.equal(shown(), "a");
	});

	it("is rejected in his own words, which stay while he looks elsewhere or it fails", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await press("[data-inbox-reject]");
		assert.ok(disabled('[data-inbox-because="words"]'), "nothing said yet");
		await paste("[data-inbox-words]", "Answer the price first");
		await openRow("b");
		await untilShown("b");
		await press("[data-inbox-reject]");
		assert.equal((await found<HTMLTextAreaElement>("[data-inbox-words]")).value, "");
		await openRow("a");
		await untilShown("a");
		await press("[data-inbox-reject]");
		assert.equal((await found<HTMLTextAreaElement>("[data-inbox-words]")).value, "Answer the price first");
		w.answers.redraft = () => ({ kind: "failed", why: "no" });
		await press('[data-inbox-because="words"]');
		await until(() => assert.match(said(), /no/));
		delete w.answers.redraft;
		await press("[data-inbox-reject]");
		await press("[data-inbox-words]");
		await w.page.user.keyboard("{Control>}{Enter}{/Control}");
		await until(() =>
			assert.deepEqual(w.made("redraft").at(-1), {
				talk: "a",
				version: "a-v1",
				why: "words",
				words: "Answer the price first",
			}),
		);
		await until(() => assert.equal(said(), t("saidRedraft")));
		assert.equal(shown(), "a");
	});

	it("a newer message closes the question what should be different, and keeps his words", async () => {
		const w = await open({ talks: [talk("a")] });
		await untilShown("a");
		await press("[data-inbox-reject]");
		await paste("[data-inbox-words]", "Say Thursday works");
		w.change("a", { version: "a-v2", draft: "" });
		await until(() => assert.ok(one("[data-inbox-why]") === null));
		w.change("a", { draft: "A new one" });
		await press("[data-inbox-reject]");
		assert.equal((await found<HTMLTextAreaElement>("[data-inbox-words]")).value, "Say Thursday works");
	});

	it("takes a quick answer together with what he wrote", async () => {
		const w = await open({ talks: [talk("a")] });
		await untilShown("a");
		await press("[data-inbox-reject]");
		await paste("[data-inbox-words]", "Leave out the link");
		await press('[data-inbox-because="long"]');
		await until(() =>
			assert.deepEqual(w.made("redraft"), [
				{ talk: "a", version: "a-v1", why: "words", words: "Leave out the link. Too long" },
			]),
		);
	});

	it("gives back what he typed when he takes a rejection back", async () => {
		await open({ talks: [talk("a")] });
		await untilShown("a");
		await write("Mine. ");
		const mine = reply();
		await press("[data-inbox-reject]");
		await press('[data-inbox-because="long"]');
		await until(() => assert.doesNotMatch(reply(), /Mine/));
		await press("[data-inbox-undo]");
		await until(() => assert.equal(reply(), mine));
	});
});

describe("putting it away", () => {
	it("No reply opens the next one, and Undo brings it back with his words", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await write("Mine. ");
		const mine = reply();
		await press("[data-inbox-no-reply]");
		await untilShown("b");
		assert.equal(said(), `${t("saidNoReply")}${t("undo")}`);
		await press("[data-inbox-undo]");
		await until(() => assert.deepEqual(w.made("undo"), [{ talk: "a", version: "a-v1" }]));
		await openRow("a");
		await untilShown("a");
		assert.equal(reply(), mine);
	});

	it("gives the next one the focus, for the keyboard", async () => {
		await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		(await found("[data-inbox-no-reply]")).focus();
		await world!.page.user.keyboard("{Enter}");
		await untilShown("b");
		await until(() => assert.equal(document.activeElement?.textContent, "Who b"));
	});

	it("Later asks until when", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await press("[data-inbox-later]");
		await press('[data-inbox-until="monday"]');
		await until(() => assert.deepEqual(w.made("later"), [{ talk: "a", version: "a-v1", until: "monday" }]));
		await untilShown("b");
	});
});

describe("the filter", () => {
	const mixed = () => [
		nadia(),
		talk("a"),
		talk("l", { place: "linkedin" }),
		talk("m", { place: "linkedin" }),
		talk("g", { place: "spare@example.net" }),
	];

	it("has each channel that waits with its number, and goes on within the one he chose", async () => {
		await open({ talks: mixed() });
		await untilShown("n");
		assert.deepEqual(
			all("[data-inbox-filter]").map((chip) => chip.textContent),
			["All 5", "Email 2", "WhatsApp 1", "LinkedIn 2"],
		);
		await filter("linkedin");
		await until(() => assert.deepEqual(rows(), ["l", "m"]));
		await untilShown("l");
		await press("[data-inbox-no-reply]");
		await untilShown("m");
		await turned();
		await press("[data-inbox-no-reply]");
		await until(() => assert.match(textOf("[data-inbox-empty]"), new RegExp(t("channelDone", "LinkedIn"))));
		await press("[data-inbox-show-all]");
		await until(() => assert.deepEqual(rows(), ["n", "a", "g"]));
	});

	it("has the mailboxes under Email", async () => {
		await open({ talks: mixed() });
		await filter("email");
		await until(() => assert.deepEqual(rows(), ["n", "g"]));
		await filter("spare@example.net");
		await until(() => assert.deepEqual(rows(), ["g"]));
		await untilShown("g");
		await press("[data-inbox-no-reply]");
		await until(() => assert.equal(textOf("[data-inbox-empty] h2"), t("channelDone", "spare@example.net")));
		await filter("spare@example.net");
		await until(() => assert.deepEqual(rows(), ["n"]));
	});

	it("holds for the other tabs, and isn't there when all is one channel", async () => {
		await open({
			talks: [
				talk("a"),
				talk("l", { place: "linkedin" }),
				talk("s", { group: "skipped", reason: "Thanks only", place: "linkedin" }),
				talk("u", { group: "skipped", reason: "A notice" }),
			],
		});
		await filter("linkedin");
		await tab("skipped");
		await until(() => assert.deepEqual(rows(), ["s"]));
		await filter("all");
		world!.set([talk("a")]);
		await tab("reply");
		await until(() => assert.ok(one("[data-inbox-filter]") === null));
	});
});

describe("the other lists", () => {
	it("To do adds a task, or makes it a reply after all", async () => {
		const task = (id: string) =>
			talk(id, { group: "task", place: "team@example.org", task: { title: `Pay ${id}`, priority: 4 }, draft: "" });
		const w = await open({ talks: [talk("a"), task("p"), task("q")] });
		await tab("todo");
		await untilShown("p");
		assert.equal(textOf("[data-inbox-task]"), "Pay p");
		assert.ok(one("[data-inbox-reply]") === null);
		await press("[data-inbox-add-task]");
		await until(() => assert.deepEqual(w.made("addTask"), [{ talk: "p", version: "p-v1" }]));
		await untilShown("q");
		await turned();
		await press("[data-inbox-wanted]");
		await until(() =>
			assert.deepEqual(w.made("redraft"), [{ talk: "q", version: "q-v1", why: "wanted", words: "" }]),
		);
		await until(() => assert.equal(said(), t("saidWanted")));
	});

	it("Skipped says why, and brings one back", async () => {
		const w = await open({ talks: [talk("s", { group: "skipped", reason: "Thanks only", draft: "" })] });
		await until(() => assert.match(textOf("[data-inbox-empty]"), new RegExp(t("emptyReply"))));
		await tab("skipped");
		await untilShown("s");
		assert.match(textOf('[data-inbox-row="s"]'), /Thanks only/);
		await press("[data-inbox-wanted]");
		await until(() => assert.equal(w.made("redraft").length, 1));
	});

	it("folds mail that isn't sorted and drafts to send below the list", async () => {
		const w = await open({
			talks: [talk("a"), talk("u", { group: "unsorted" }), talk("d", { group: "draft", draft: "Saved words" })],
		});
		await untilShown("a");
		assert.deepEqual(rows(), ["a"]);
		await press('[data-inbox-folded="drafts"] button');
		await openRow("d");
		await untilShown("d");
		assert.match(textOf('[data-inbox-talk="d"]'), /Saved words/);
		assert.ok(one("[data-inbox-save]") === null);
		await press("[data-inbox-remove]");
		await until(() => assert.deepEqual(w.made("noReply"), [{ talk: "d", version: "d-v1" }]));
	});

	it("closes the open one with its folded group, and doesn't call it handled", async () => {
		await open({ talks: [talk("a"), talk("d", { group: "draft" })] });
		await press('[data-inbox-folded="drafts"] button');
		await openRow("d");
		await untilShown("d");
		await press('[data-inbox-folded="drafts"] button');
		await untilShown("a");
		assert.ok(one("[data-inbox-gone]") === null);
	});

	it("finds the list of a conversation opened by its address, and says when there is none", async () => {
		await open({ talks: [talk("a"), talk("s", { group: "skipped" })] }, <Routed at="s" />);
		await untilShown("s");
		assert.deepEqual(rows(), ["s"]);
		await world!.close();
		await open({ talks: [talk("a")] }, <Routed at="old" />);
		await found("[data-inbox-gone]");
	});

	it("shows a draft that went wrong first, with what to do", async () => {
		await open({ talks: [talk("w", { group: "wrong", problem: "It went to other people" }), talk("a")] });
		await untilShown("w");
		assert.match(textOf('[data-inbox-row="w"]'), new RegExp(t("wrong")));
		assert.match(textOf('[data-inbox-talk="w"]'), /It went to other people/);
		assert.ok(one("[data-inbox-save]") === null);
	});
});

describe("what a tester found", () => {
	it("two quick presses put one person away, not two", async () => {
		const w = await open({ talks: [talk("a"), talk("b"), talk("c")] });
		await untilShown("a");
		await press("[data-inbox-no-reply]");
		await untilShown("b");
		await press("[data-inbox-no-reply]");
		await settle();
		assert.equal(w.made("noReply").length, 1);
		assert.equal(shown(), "b");
	});

	it("one he left alone is with the skipped ones, and says so", async () => {
		await open({ talks: [talk("a", { group: "skipped", left: true, reason: "" })] });
		await tab("skipped");
		await untilShown("a");
		assert.match(textOf('[data-inbox-row="a"]'), new RegExp(t("leftAlone")));
		assert.ok(one("[data-inbox-wanted]") !== null);
	});

	it("an emptied box has the suggestion again when he comes back, not at once", async () => {
		await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await press("[data-inbox-reply]");
		await world!.page.user.keyboard("{Control>}a{/Control}{Backspace}");
		await until(() => assert.equal(reply(), ""));
		assert.ok(disabled("[data-inbox-save]"));
		await openRow("b");
		await untilShown("b");
		await openRow("a");
		await untilShown("a");
		assert.equal(reply(), "Draft for a");
	});

	it("a new suggestion beside his own words is offered, never put in their place", async () => {
		const w = await open({ talks: [talk("a")] });
		await untilShown("a");
		await write("Mine. ");
		const mine = reply();
		w.change("a", { draft: "Another suggestion" });
		await found("[data-inbox-newer]");
		assert.equal(reply(), mine);
		await press("[data-inbox-newer] button");
		await until(() => assert.equal(reply(), "Another suggestion"));
		assert.ok(one("[data-inbox-newer]") === null);
	});

	it("a rejected suggestion can't be saved while another one is written", async () => {
		const w = await open({ talks: [talk("a")] });
		await untilShown("a");
		w.change("a", { writing: true });
		await until(() => assert.equal(reply(), ""));
		assert.ok(disabled("[data-inbox-save]"));
	});

	it("many recipients are named in short, and all at a press", async () => {
		const many = (count: number, at: string) => Array.from({ length: count }, (_, i) => `p${i}@${at}.test`);
		await open({ talks: [nadia({ to: many(50, "to"), cc: many(50, "cc") })] });
		await untilShown("n");
		assert.match(textOf("[data-inbox-to]"), /p2@to\.test\s*Cc p0@cc\.test, p1@cc\.test, p2@cc\.test and 94 more/);
		assert.doesNotMatch(textOf("[data-inbox-to]"), /p3@/);
		await press("[data-inbox-all-to]");
		await until(() => assert.match(textOf("[data-inbox-to]"), /p49@to\.test.*p49@cc\.test/s));
	});

	it("the list is one stop for Tab, and Enter on a line goes to the reply box", async () => {
		await open({ talks: [talk("a"), talk("b"), talk("c")] });
		await untilShown("a");
		assert.deepEqual(
			all("[data-inbox-row]").map((row) => row.tabIndex),
			[0, -1, -1],
		);
		(await found('[data-inbox-row="a"]')).focus();
		await world!.page.user.keyboard("{ArrowDown}{Enter}");
		await untilShown("b");
		await until(() => assert.ok(document.activeElement === one("[data-inbox-reply]")));
	});

	it("Undo opens the one he took back", async () => {
		await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await press("[data-inbox-no-reply]");
		await untilShown("b");
		await press("[data-inbox-undo]");
		await untilShown("a");
	});

	it("shows what he had typed when a conversation goes", async () => {
		const w = await open({ talks: [talk("a"), talk("b")] });
		await untilShown("a");
		await write("Half a reply. ");
		w.set([talk("b")]);
		await until(() => assert.match(textOf("[data-inbox-lost-words]"), /Half a reply/));
	});

	it("the filter holds for the folded groups, with their numbers", async () => {
		await open({
			talks: [
				talk("a"),
				talk("l", { place: "linkedin" }),
				talk("d", { group: "draft" }),
				talk("e", { group: "draft", place: "linkedin" }),
			],
		});
		await until(() => assert.match(textOf('[data-inbox-folded="drafts"]'), /\(2\)/));
		await filter("linkedin");
		await until(() => assert.match(textOf('[data-inbox-folded="drafts"]'), /\(1\)/));
		await press('[data-inbox-folded="drafts"] button');
		await until(() => assert.deepEqual(rows(), ["l", "e"]));
	});

	it("says when every place is off, and what no check times means", async () => {
		await open({ checks: { last: Date.now() as never } });
		await until(() => assert.match(textOf("[data-inbox-empty]"), new RegExp(t("emptyOff"))));
		await press("[data-inbox-settings]");
		await paste("[data-inbox-times]", " ");
		await until(() => assert.match(textOf("[data-inbox-settings-sheet]"), new RegExp(t("settingsTimesNone"))));
	});

	it("a text that is too long stays whole, and can't be saved", async () => {
		await open({ talks: [talk("a", { draft: "a".repeat(20_001) })] });
		await untilShown("a");
		assert.ok(disabled("[data-inbox-save]"));
		assert.match(textOf("[data-inbox-talk]"), /1 letters too long to save/);
	});
});

describe("text can't act", () => {
	it("shows a person's message, name, subject, reason and suggestion as text", async () => {
		const bad = '<img src="https://evil.example/x.png"><script>alert(1)</script> ![p](https://evil.example/y.png)';
		await open({
			talks: [
				nadia({
					who: bad,
					subject: bad,
					reason: bad,
					draft: bad,
					messages: [{ mine: false, who: bad, text: bad, at: Date.now() }],
				}),
			],
		});
		await untilShown("n");
		assert.ok(textOf("[data-inbox-talk]").includes(bad));
		assert.deepEqual(
			all("[data-inbox] :is(img, iframe, script, video, audio, object, embed)").map((each) => each.outerHTML),
			[],
		);
		assert.ok(one("[data-inbox] a[href*='evil.example']") === null);
	});
});

describe("when it looks", () => {
	it("says when it looked, and looks when he asks", async () => {
		const w = await open({ checks: { last: Date.now() as never } });
		await until(() => assert.match(textOf("[data-inbox-last]"), /^Checked \d\d:\d\d$/));
		await press("[data-inbox-check]");
		await until(() => assert.equal(w.made("check").length, 1));
		w.checks({ checking: true });
		await until(() => assert.equal(textOf("[data-inbox-last]"), t("checking")));
		assert.ok(disabled("[data-inbox-check]"));
	});

	it("names each place that couldn't be looked at, and never says that nobody waits then", async () => {
		const since = (Date.now() - MINUTE) as never;
		await open({
			checks: {
				places: [
					place("whatsapp", { kind: "closed", since }),
					place("x", { kind: "closed", since }),
					place("team@example.org", { kind: "sign-in", why: "expired", since }),
					place("spare@example.net", { left: 12 }),
				],
			},
		});
		await until(() => assert.match(textOf('[data-inbox-trouble="beeper"]'), /WhatsApp and X were not checked/));
		assert.match(textOf('[data-inbox-trouble="team@example.org"]'), /signed in again/);
		assert.match(textOf('[data-inbox-trouble="spare@example.net-left"]'), /12 more/);
		assert.match(textOf("[data-inbox-empty]"), new RegExp(t("emptyKnown").slice(0, 30)));
	});

	it("says why no suggestions come, and tries again", async () => {
		const w = await open({ checks: { drafts: { problem: "It is out of credit", model: "grok-4.7" } } });
		await until(() => assert.match(textOf('[data-inbox-trouble="drafts"]'), /grok-4\.7: It is out of credit/));
		await press("[data-inbox-draft-again]");
		await until(() => assert.equal(w.made("draftAgain").length, 1));
	});
});

describe("settings", () => {
	it("reads times as people write them and refuses wrong ones", () => {
		assert.deepEqual(timesOf("9.30; 11:00 9:30,"), ["09:30", "11:00"]);
		assert.deepEqual(timesOf(""), []);
		for (const wrong of ["24:00", "11:60", "9", "930", "11:0", "noon", "11:00, x", "-1:00", "11h00"])
			assert.equal(timesOf(wrong), undefined, wrong);
	});

	it("saves the times, and not wrong ones", async () => {
		const w = await open();
		await press("[data-inbox-settings]");
		await paste("[data-inbox-times]", "25:00");
		await until(() => assert.match(textOf("[data-inbox-settings-sheet]"), new RegExp(t("settingsTimesWrong"))));
		assert.ok(disabled("[data-inbox-save-times]"));
		await paste("[data-inbox-times]", "11:00, 9.30");
		await press("[data-inbox-save-times]");
		await until(() =>
			assert.deepEqual(w.made("choose"), [{ times: ["09:30", "11:00"], off: [], model: null, autoTasks: false }]),
		);
	});

	it("has the places of its own side alone", async () => {
		const w = await open({}, <Routed side="company" />);
		await press("[data-inbox-settings]");
		await found("[data-inbox-place]");
		assert.deepEqual(
			all("[data-inbox-place]").map((row) => row.getAttribute("data-inbox-place")),
			["contact@example.com", "instagram"],
		);
		const row = await found('[data-inbox-place="instagram"]');
		await w.page.user.click(
			row.matches('[role="switch"]') ? row : row.querySelector<HTMLElement>('[role="switch"]')!,
		);
		await until(() => assert.deepEqual((w.made("choose")[0] as { off: string[] }).off, ["instagram"]));
	});
});

describe("what it learned", () => {
	const learned = (id: string, more: Partial<Lesson> = {}): Lesson => ({
		id,
		where: "all",
		text: `Lesson ${id}`,
		from: "reject",
		at: Date.now() as Lesson["at"],
		...more,
	});
	const rowsOf = () => all("[data-inbox-lesson]").map((row) => row.textContent ?? "");

	it("lists each lesson with where it holds and comes from, and how many replies he left as they were", async () => {
		await open({
			lessons: [learned("a"), learned("b", { where: "whatsapp", from: "change", text: "<b>No greeting</b>" })],
			learning: { used: 12, same: 7 },
		});
		await press("[data-inbox-settings]");
		await until(() => assert.equal(rowsOf().length, 2));
		assert.match(rowsOf()[0]!, /Lesson a.*Every reply, from a reject/);
		assert.match(rowsOf()[1]!, /<b>No greeting<\/b>.*WhatsApp, from what you sent/);
		assert.match(
			textOf("[data-inbox-lessons]"),
			/answered 12 people who had a suggestion, 7 of them with it unchanged/,
		);
	});

	it("changes one, adds one, takes one out and puts it back", async () => {
		const w = await open({ lessons: [learned("a"), learned("b")] });
		await press("[data-inbox-settings]");
		await press('[data-inbox-lesson="a"]');
		assert.ok(disabled("[data-inbox-lesson-save]"), "nothing changed yet");
		await paste("[data-inbox-lesson-text]", "Two sentences at most");
		await press("[data-inbox-lesson-save]");
		await until(() =>
			assert.deepEqual(w.made("keepLesson"), [{ id: "a", text: "Two sentences at most", where: "all" }]),
		);
		await until(() => assert.match(rowsOf().join(), /Two sentences at most.*written by you/));
		await press("[data-inbox-add-lesson]");
		await paste("[data-inbox-lesson-text]", "Say no kindly");
		await press("[data-inbox-lesson-save]");
		await until(() => assert.deepEqual(w.made("keepLesson").at(-1), { id: "", text: "Say no kindly", where: "all" }));
		await until(() => assert.equal(rowsOf().length, 3));
		await press('[data-inbox-lesson="b"]');
		await press("[data-inbox-lesson-remove]");
		await until(() => assert.equal(rowsOf().length, 2));
		await press("[data-inbox-lesson-back]");
		await until(() => assert.equal(rowsOf().length, 3));
		assert.deepEqual(w.made("removeLesson"), [
			{ id: "b", gone: true },
			{ id: "b", gone: false },
		]);
	});

	it("says why one can't be kept, with his words still there", async () => {
		const w = await open({});
		w.answers.keepLesson = () => ({ refused: "That lesson is there already." });
		await press("[data-inbox-settings]");
		await press("[data-inbox-add-lesson]");
		await paste("[data-inbox-lesson-text]", "Again");
		await press("[data-inbox-lesson-save]");
		await until(() => assert.match(textOf("[data-inbox-lesson-editor]"), /there already/));
		assert.equal(one<HTMLTextAreaElement>("[data-inbox-lesson-text]")?.value, "Again");
	});

	it("keeps what he types when the lesson is replaced meanwhile, or he closes the settings", async () => {
		const w = await open({ lessons: [learned("a")] });
		await press("[data-inbox-settings]");
		await press('[data-inbox-lesson="a"]');
		await paste("[data-inbox-lesson-text]", "Mine");
		w.lessons([learned("b")]);
		await until(() => assert.deepEqual(rowsOf().length, 1));
		assert.equal(one<HTMLTextAreaElement>("[data-inbox-lesson-text]")?.value, "Mine");
		assert.ok(one("[data-inbox-lesson-remove]") === null);
		await press("[data-inbox-lesson-save]");
		await until(() => assert.deepEqual(w.made("keepLesson"), [{ id: "", text: "Mine", where: "all" }]));
	});

	it("says when a look for lessons failed", async () => {
		await open({ learning: { problem: "No model" } });
		await press("[data-inbox-settings]");
		await until(() => assert.match(textOf("[data-inbox-lessons-trouble]"), /No model/));
	});
});

describe("on a phone", () => {
	it("is two screens: the list, then the conversation, and Back", async () => {
		await open({ viewport: PHONE, talks: [talk("a"), talk("b")] });
		await until(() => assert.deepEqual(rows(), ["a", "b"]));
		await settle();
		assert.equal(shown(), undefined, "nothing opens by itself");
		await openRow("b");
		await untilShown("b");
		assert.ok(one("[data-inbox]")!.hasAttribute("data-open"));
		await write("Half. ");
		await press("[data-inbox-back]");
		await until(() => assert.equal(shown(), undefined));
		assert.ok(!one("[data-inbox]")!.hasAttribute("data-open"));
		await openRow("b");
		await until(() => assert.match(reply(), /Half\./));
	});

	it("says in the open conversation what became of a press", async () => {
		const w = await open({ viewport: PHONE, talks: [talk("a")] });
		await openRow("a");
		w.answers.save = () => ({ kind: "changed", why: "" });
		await press("[data-inbox-save]");
		await until(() => assert.equal(textOf("section [data-inbox-said]"), t("saidChanged")));
	});

	it("returns to the list with the line after a press", async () => {
		await open({ viewport: PHONE, talks: [talk("a"), talk("b")] });
		await openRow("a");
		await press("[data-inbox-save]");
		await until(() => assert.deepEqual(rows(), ["b"]));
		assert.equal(said(), t("saidSaved", "WhatsApp"));
		assert.equal(shown(), undefined);
	});
});
