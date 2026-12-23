// The list and an agent's card on page stand-ins: values are asked for one at a time and go again, nothing is replaced
// or deleted without a yes, and nobody but the owner is offered anything.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { messages } from "../messages.ts";
import { OwnSecrets } from "../own.ts";
import { SecretRequestForm } from "../request-form.tsx";
import { SecretEditorForm } from "../secret-editor.tsx";
import { SecretsRailButton, SecretsSettingRow } from "../secrets-list.tsx";

/** What the stand-in fnox holds. */
let values: Map<string, { value: string; description: string }>;
/** The calls made to it, a value never needed to tell them apart. */
let calls: string[];
let failing: string | undefined;
let page: PageStandIns | undefined;
let copied: string[];

beforeEach(() => {
	values = new Map([["DEMO_KEY", { value: "demo value", description: "for the demo" }]]);
	calls = [];
	copied = [];
	failing = undefined;
});
afterEach(async () => {
	mock.timers.reset();
	const errors = page?.errors ?? [];
	await page?.close(context);
	page = undefined;
	assert.deepEqual(errors, []);
});

async function open(owner = true): Promise<PageStandIns> {
	const called = (name: string) => {
		calls.push(name);
		if (failing !== undefined) throw invalid("args", failing);
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			serve: [
				{
					serve: (host) =>
						host.serve(
							OwnSecrets,
							(_params, _principal, _admitted) => ({
								list: async () => {
									called("list");
									return [...values].map(([name, { description }]) => ({ name, description }));
								},
								read: async ({ name }) => {
									called(`read ${name}`);
									return { value: values.get(name)!.value };
								},
								save: async ({ name, value, description, replace }) => {
									called(`save ${name}${replace ? " replace" : ""}`);
									if (values.has(name) && !replace) return "exists" as const;
									values.set(name, { value, description });
									return "saved" as const;
								},
								describe: async ({ name, description }) => {
									called(`describe ${name}`);
									values.set(name, { value: values.get(name)!.value, description });
									return null;
								},
								remove: async ({ name }) => {
									called(`remove ${name}`);
									values.delete(name);
									return null;
								},
							}),
							{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
						),
				},
			],
		},
		context,
	);
	return page;
}

const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const found = <E extends HTMLElement = HTMLElement>(selector: string): Promise<E> =>
	waitFor(() => {
		const element = one<E>(selector);
		assert.ok(element !== null, selector);
		return element!;
	});
const press = async (selector: string) => page!.user.click(await found(selector));
const type = async (selector: string, text: string) => {
	await press(selector);
	await page!.user.paste(text);
};
const text = () => document.body.textContent ?? "";

function clipboard(works: boolean) {
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: works ? { writeText: async (value: string) => void copied.push(value) } : undefined,
	});
}

it("lists names without values, shows one for 30 seconds, and only one at a time", async () => {
	values.set("SECOND", { value: "second value", description: "" });
	(await open()).render(<SecretsRailButton />);
	await press("[data-secrets-rail]");
	await found('[data-secrets-row="DEMO_KEY"]');
	assert.match(text(), /for the demo/);
	assert.doesNotMatch(text(), /demo value/);
	assert.deepEqual([...new Set(calls)], ["list"], "no value was asked for");
	mock.timers.enable({ apis: ["setTimeout"] });
	one('[data-secrets-show="DEMO_KEY"]')!.click();
	for (let at = 0; at < 200 && one("[data-secrets-shown]") === null; at++) await new Promise(setImmediate);
	assert.equal(one("[data-secrets-shown]")!.textContent, "demo value");
	// The effect that starts the time runs after the value shows.
	for (let at = 0; at < 20; at++) await new Promise(setImmediate);
	mock.timers.tick(29_000);
	await new Promise(setImmediate);
	assert.ok(one("[data-secrets-shown]") !== null);
	mock.timers.tick(1_100);
	for (let at = 0; at < 200 && one("[data-secrets-shown]") !== null; at++) await new Promise(setImmediate);
	mock.timers.reset();
	assert.doesNotMatch(text(), /demo value/);
	await press('[data-secrets-show="DEMO_KEY"]');
	await found('[data-secrets-shown="DEMO_KEY"]');
	await press('[data-secrets-show="SECOND"]');
	await found('[data-secrets-shown="SECOND"]');
	assert.equal(one('[data-secrets-shown="DEMO_KEY"]'), null);
	await press("[data-sheet-close]");
	await waitFor(() => assert.equal(one("[data-secrets-row]"), null));
	await press("[data-secrets-rail]");
	await found('[data-secrets-row="SECOND"]');
	assert.equal(one("[data-secrets-shown]"), null, "opened again, nothing shows");
});

it("copies without showing, and says when the browser doesn't let it", async () => {
	(await open()).render(<SecretsSettingRow />);
	await press("[data-secrets-setting]");
	await found('[data-secrets-row="DEMO_KEY"]');
	clipboard(true);
	await press('[data-secrets-copy="DEMO_KEY"]');
	await waitFor(() => assert.deepEqual(copied, ["demo value"]));
	assert.doesNotMatch(text(), /demo value/);
	clipboard(false);
	await press('[data-secrets-copy="DEMO_KEY"]');
	await waitFor(() => assert.match(text(), /Not copied/));
	assert.doesNotMatch(text(), /demo value/);
});

it("adds a secret, checks its name, and replaces one only after a yes", async () => {
	(await open()).render(<SecretsRailButton />);
	await press("[data-secrets-rail]");
	await press("[data-secrets-add]");
	await type("[data-secrets-name]", "bad name");
	await waitFor(() => assert.match(text(), /don't start with a digit/));
	assert.equal(one<HTMLButtonElement>("[data-secrets-save]")!.disabled, true);
	await page!.user.clear(one("[data-secrets-name]")!);
	await type("[data-secrets-name]", "DEMO_KEY");
	assert.equal(one<HTMLButtonElement>("[data-secrets-save]")!.disabled, true, "no value yet");
	await type("[data-secrets-value]", "line 1\nline 2");
	await press("[data-secrets-save]");
	await found("[data-secrets-exists]");
	assert.equal(values.get("DEMO_KEY")!.value, "demo value", "the old value stays until he says yes");
	await press("[data-secrets-replace]");
	await found('[data-secrets-row="DEMO_KEY"]');
	assert.equal(values.get("DEMO_KEY")!.value, "line 1\nline 2");
	assert.deepEqual(
		calls.filter((call) => call.startsWith("save")),
		["save DEMO_KEY", "save DEMO_KEY replace"],
	);
});

it("changes what a secret is for without touching its value", async () => {
	(await open()).render(<SecretsRailButton />);
	await press("[data-secrets-rail]");
	await press('[data-secrets-edit="DEMO_KEY"]');
	const field = await found<HTMLInputElement>("[data-secrets-description]");
	assert.equal(field.value, "for the demo");
	await page!.user.clear(field);
	await type("[data-secrets-description]", "for tests");
	await press("[data-secrets-save]");
	await found('[data-secrets-row="DEMO_KEY"]');
	assert.deepEqual(values.get("DEMO_KEY"), { value: "demo value", description: "for tests" });
	assert.ok(!calls.some((call) => call.startsWith("save")));
});

it("deletes only after a yes", async () => {
	(await open()).render(<SecretsRailButton />);
	await press("[data-secrets-rail]");
	await press('[data-secrets-remove="DEMO_KEY"]');
	await press("[data-things-confirm-cancel]");
	assert.ok(values.has("DEMO_KEY"));
	await press('[data-secrets-remove="DEMO_KEY"]');
	await press("[data-things-confirm-go]");
	await found("[data-secrets-none]");
	assert.equal(values.size, 0);
});

it("says what is wrong instead of an empty list, and tries again", async () => {
	failing = "fnox is away";
	(await open()).render(<SecretsRailButton />);
	await press("[data-secrets-rail]");
	await waitFor(() => assert.ok([...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")));
	assert.equal(one("[data-secrets-none]"), null);
	failing = undefined;
	await page!.user.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Try again")!);
	await found('[data-secrets-row="DEMO_KEY"]');
});

it("offers nobody but the owner a button", async () => {
	(await open(false)).render(
		<div data-probe="">
			<SecretsRailButton />
			<SecretsSettingRow />
		</div>,
	);
	await found("[data-probe]");
	await new Promise((done) => setTimeout(done, 50));
	assert.equal(one("[data-probe]")!.childElementCount, 0);
	assert.deepEqual(calls, []);
});

/** What the card did with the request. */
let replies: string[];

type FormProps = Parameters<typeof SecretRequestForm>[0];
const card = (input: FormProps["input"], more: Partial<FormProps> = {}) => {
	replies = [];
	return {
		request: "r1" as FormProps["request"],
		workspace: ids.workspace("pi"),
		place: "Root",
		openSheet: () => {},
		input,
		why: "<b>for</b> pictures",
		asker: "Agent",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: true,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => replies.push("draft"),
		answer: async (value: object) => void replies.push(`answer ${JSON.stringify(value)}`),
		decline: async () => void replies.push("decline"),
		...more,
	} as FormProps;
};

it("saves a card's value first and then answers without it", async () => {
	(await open()).render(<SecretRequestForm {...card({ name: "NEW_KEY", replaces: false })} />);
	await type("[data-secrets-value]", "typed value");
	await press("[data-secrets-save]");
	await waitFor(() => assert.deepEqual(replies, ["answer {}"]));
	assert.deepEqual(values.get("NEW_KEY"), { value: "typed value", description: "<b>for</b> pictures" });
	// The answer failed (nothing settled the request): only the answer is tried again.
	await found("[data-secrets-saved]");
	assert.equal(one("[data-secrets-value]"), null);
	await press("[data-secrets-tell]");
	await waitFor(() => assert.deepEqual(replies, ["answer {}", "answer {}"]));
	assert.equal(calls.filter((call) => call.startsWith("save")).length, 1);
});

it("says on a settled card that the secret is saved", async () => {
	const settled = { status: "resolved", canAnswer: false } as const;
	(await open(false)).render(<SecretRequestForm {...card({ name: "NEW_KEY", replaces: false }, settled)} />);
	assert.equal((await found("[data-secrets-done]")).textContent, "NEW_KEY is saved.");
	assert.deepEqual(calls, []);
});

it("keeps a card open when saving fails, and declines without saving", async () => {
	(await open()).render(<SecretRequestForm {...card({ name: "NEW_KEY", replaces: false })} />);
	await type("[data-secrets-value]", "typed value");
	failing = "fnox is away";
	await press("[data-secrets-save]");
	await waitFor(() => assert.ok(calls.length > 0));
	await waitFor(() => assert.equal(one<HTMLButtonElement>("[data-secrets-save]")!.disabled, false));
	assert.deepEqual(replies, []);
	assert.equal(one<HTMLTextAreaElement>("[data-secrets-value]")!.value, "typed value");
	await page!.user.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Decline")!);
	assert.deepEqual(replies, ["decline"]);
	assert.ok(!values.has("NEW_KEY"));
});

it("doesn't let an older card overwrite a secret made in the meantime", async () => {
	(await open()).render(<SecretRequestForm {...card({ name: "DEMO_KEY", replaces: false })} />);
	await type("[data-secrets-value]", "older card");
	await press("[data-secrets-save]");
	await found("[data-secrets-exists]");
	assert.equal(values.get("DEMO_KEY")!.value, "demo value");
	await press("[data-secrets-keep]");
	assert.deepEqual(replies, ["answer {}"]);
	assert.equal(values.get("DEMO_KEY")!.value, "demo value");
	await press("[data-secrets-replace]");
	await waitFor(() => assert.deepEqual(values.get("DEMO_KEY"), { value: "older card", description: "for the demo" }));
});

it("replaces at once where the card said so", async () => {
	(await open()).render(<SecretRequestForm {...card({ name: "DEMO_KEY", replaces: true })} />);
	await type("[data-secrets-value]", "new value");
	await press("[data-secrets-save]");
	await waitFor(() => assert.equal(values.get("DEMO_KEY")!.value, "new value"));
	assert.match(messages.in(undefined)("requestReplace", "DEMO_KEY"), /replaces the current value/);
});

it("links only an https address, by its whole host", async () => {
	const opened = await open();
	for (const [url, host] of [
		["https://replicate.com/account/api-tokens", "replicate.com"],
		["https://replicate.com.evil.example/x", "replicate.com.evil.example"],
		["http://replicate.com", undefined],
		["javascript:alert(1)", undefined],
		["https://replicate.com@evil.example/", undefined],
		["<img src=x>", undefined],
	] as const) {
		opened.render(<SecretRequestForm {...card({ name: "NEW_KEY", replaces: false, url })} key={url} />);
		await found("[data-secrets-value]");
		await waitFor(() => assert.equal(one("[data-secrets-get]")?.textContent, host && `Get it at ${host}`, url));
	}
});

it("gives somebody who can't answer nothing to fill in", async () => {
	(await open(false)).render(
		<div data-probe="">
			<SecretRequestForm {...card({ name: "NEW_KEY", replaces: false }, { canAnswer: false })} />
		</div>,
	);
	await found("[data-probe]");
	assert.equal(one("[data-probe]")!.childElementCount, 0);
	assert.deepEqual(calls, []);
});

it("offers another plugin's page the form for one secret, its name fixed, replacing only after a yes", async () => {
	let done = 0;
	const props = { about: "for Studio", onCancel: () => undefined, onDone: () => void done++ };
	(await open()).render(<SecretEditorForm name="NEW_KEY" {...props} />);
	await found("[data-secrets-value]");
	assert.equal(one("[data-secrets-name]"), null, "the name is no field");
	assert.match(one("[data-secrets-editing]")!.textContent ?? "", /NEW_KEY/);
	assert.equal(one<HTMLInputElement>("[data-secrets-description]")!.value, "for Studio");
	await type("[data-secrets-value]", "new value");
	await press("[data-secrets-save]");
	await waitFor(() => assert.equal(done, 1));
	assert.deepEqual(values.get("NEW_KEY"), { value: "new value", description: "for Studio" });
	await page!.close(context);
	(await open()).render(<SecretEditorForm name="DEMO_KEY" {...props} />);
	await type("[data-secrets-value]", "another");
	await press("[data-secrets-save]");
	await found("[data-secrets-exists]");
	assert.equal(values.get("DEMO_KEY")!.value, "demo value", "not replaced yet");
	await press("[data-secrets-replace]");
	await waitFor(() => assert.equal(done, 2));
	assert.equal(values.get("DEMO_KEY")!.value, "another");
	assert.equal(values.get("DEMO_KEY")!.description, "for the demo", "what it is for stays");
});

it("offers that form to nobody but the owner", async () => {
	const props = { about: "", onCancel: () => undefined, onDone: () => undefined };
	(await open(false)).render(<SecretEditorForm name="NEW_KEY" {...props} />);
	await found("[data-secrets-owner-only]");
	assert.equal(one("[data-secrets-value]"), null);
	assert.deepEqual(calls, []);
});
