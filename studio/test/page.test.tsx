// Studio in Pi's page on page stand-ins: its button in the sidebar, the addresses it had as an app, and a person without a
// role on it. The page inside is `core/tests`' to test.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, memberNames } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { StudioHere, StudioKind } from "../contract.ts";
import { studioRoute } from "../place.ts";
import { OldAddress } from "../studio-view.tsx";
import { RailButton } from "../web.tsx";

const PI = ids.workspace("pi");
const STUDIO = ids.thing("studio");

const METHODS = memberNames(StudioKind.contract).methods;

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The page as a person who has a role on the studio, or none. */
async function open(letIn: boolean): Promise<PageStandIns> {
	const here: StandIn = {
		serve: (host) =>
			host.serve(
				StudioHere,
				(_params, _principal, _admitted, self) => ({
					studio: standInValue(STUDIO).watch(self),
					pi: standInValue(PI).watch(self),
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	const quiet = (async () => undefined) as never;
	const studio = standIn(
		StudioKind,
		({ self }) =>
			({
				trouble: () => standInValue<string | null>(null).watch(self),
				config: () => standInValue({}).watch(self),
				keys: () => standInValue<string[]>([]).watch(self),
				signIns: () => standInValue({ grok: { state: "none" }, chatgpt: { state: "none" } } as const).watch(self),
				frames: () => self.events(),
				...Object.fromEntries(METHODS.map((name) => [name, quiet])),
			}) as never,
	);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: letIn },
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: letIn ? [{ thing: STUDIO, kind: StudioKind.name, name: "Studio", ticks: ["use"] }] : [],
				children: [],
			},
			builtIns: ["things"],
			serve: [here, studio],
			allowWarnings: "the page inside reads more than this test shows",
		},
		context,
	);
	return page;
}

async function until(check: () => void): Promise<void> {
	const end = Date.now() + 3_000;
	for (;;) {
		try {
			check();
			return;
		} catch (error) {
			if (Date.now() > end) throw error;
			await new Promise((done) => setTimeout(done, 5));
		}
	}
}

const PICTURE = { mode: "gallery", asset: "01MAFDK7DDB7EGGQJ4QVVRZCHT" } as const;
const route = (value: object) => ({ value, go: () => undefined, replace: () => undefined }) as never;
const at = (address: string) => {
	const url = new URL(address, "http://pi");
	return { path: url.pathname, app: url.searchParams.get("app") };
};

describe("Studio in the sidebar", () => {
	it("has one button, to its view in the coding app", async () => {
		const page = await open(true);
		page.render(<RailButton />);
		await until(() => assert.ok(document.querySelector("[data-studio-rail]")));
		const { path, app } = at(document.querySelector<HTMLAnchorElement>("[data-studio-rail]")?.href ?? "");
		assert.match(path, new RegExp(`/${PI}/t/${STUDIO}$`));
		assert.equal(app, "pi.coding.app");
	});

	it("isn't there for a person without a role on it", async () => {
		(await open(false)).render(<RailButton />);
		await new Promise((done) => setTimeout(done, 100));
		assert.equal(document.querySelector("[data-studio-rail]"), null);
	});
});

describe("an address from when it was an app", () => {
	it("goes on to the same picture beside the sidebar, in place of the old address", async () => {
		const page = await open(true);
		const { moves } = page.log;
		page.render(<OldAddress path={[]} root={null} focus={null} route={route(PICTURE)} />);
		await until(() => assert.ok(moves.some(({ to }) => to.includes(PICTURE.asset))));
		const last = moves.at(-1);
		assert.equal(last?.kind, "replace");
		assert.match(at(last?.to ?? "").path, new RegExp(`/${STUDIO}/-/gallery/${PICTURE.asset}$`));
		assert.equal(at(last?.to ?? "").app, "pi.coding.app");
	});

	it("tells a person without a role that Studio isn't theirs, and goes nowhere", async () => {
		const page = await open(false);
		const { moves } = page.log;
		const before = moves.length;
		page.render(<OldAddress path={[]} root={null} focus={null} route={route(PICTURE)} />);
		await until(() => assert.ok(document.querySelector("[data-studio-none]")));
		assert.equal(moves.length, before);
	});
});

describe("Studio's piece of the address", () => {
	it("reads what it writes, and nothing else", () => {
		assert.deepEqual(studioRoute.parse(studioRoute.format(PICTURE)), { value: PICTURE, inner: [] });
		assert.deepEqual(studioRoute.parse([]), { value: {}, inner: [] });
		assert.equal(studioRoute.parse(["image", PICTURE.asset]), undefined);
		assert.equal(studioRoute.parse(["elsewhere"]), undefined);
	});
});
