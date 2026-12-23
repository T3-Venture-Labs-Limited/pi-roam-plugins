// Who is connected to what, and that nothing on the map lies on top of something else.

import assert from "node:assert/strict";
import { it } from "node:test";
import { layoutOf } from "../page/map-layout.ts";
import { worldOf } from "../page/world.ts";
import { noteOf } from "./page-stand-ins.ts";

const people = noteOf(
	"People and things.md",
	[
		"## People",
		'- **Wilma Rye** (person; also: Willy, "the baker", its chef): bakes at the bakery. (you, 2026-11-11)',
		"- **Peter Oat** (person): repairs. (you, 2026-11-12)",
		"- **Peter Corn** (person): sells. (you, 2026-11-12)",
		"## Shops",
		"- **Crumbs** (company; also: bakery): sells bread. (file, 2026-11-12)",
		"- **The Old Mill** (company): flour. (file, 2026-11-12)",
		"- Not about anyone. (you, 2026-11-12)",
	].join("\n"),
);
const bakery = noteOf(
	"Projects/Bakery.md",
	"## Always\n- Wilma opens Crumbs. (you, 2026-12-01)\n- See ~/x/Wilma and Wilmar. (you, 2026-12-02)\n",
);
const tea = noteOf("Projects/Tea shop.md", "- Willy and Peter buy from The Old Mill. (you, 2026-12-03)\n");
const about = noteOf("About me.md", "- Sam. (you, 2026-10-01)\n");

it("connects by the names a line has, and nothing else", () => {
	const world = worldOf([about, bakery, tea, people], "You");
	const wilma = world.places.get("wilma-rye")!;
	assert.deepEqual(
		wilma.memories.map(({ plain }) => plain.slice(0, 12)),
		["Wilma Rye (p", "Willy and Pe", "Wilma opens "],
	);
	assert.deepEqual(
		wilma.near.map(({ name }) => name),
		["Bakery", "Tea shop", "The Old Mill"],
	);
	assert.ok(world.places.get("crumbs") === undefined, "it is the project Bakery");
	assert.equal(world.places.get("bakery")!.about, "sells bread.");
	assert.deepEqual(
		world.around.get("bakery")!.map(({ name }) => name),
		["Wilma Rye"],
	);
	assert.deepEqual(
		world.free.map(({ name }) => name),
		["Peter Oat", "Peter Corn"],
		"Peter could be either",
	);
	assert.deepEqual(
		world.self!.near.map(({ name }) => name),
		["Bakery", "Tea shop"],
	);
	assert.deepEqual(
		world.named("Wilma, Tea shop and Crumbs/x").map(({ text, place }) => [text, place?.id]),
		[
			["Wilma", "wilma-rye"],
			[", ", undefined],
			["Tea shop", "tea-shop"],
			[" and ", undefined],
			["Crumbs", "bakery"],
			["/x", undefined],
		],
	);
	assert.deepEqual(worldOf([], "You").named("Wilma"), [{ text: "Wilma" }]);
});

it("keeps names apart and inside, however many there are", () => {
	const many = Array.from(
		{ length: 40 },
		(_, at) => `- **Person number ${at}** (person): of the bakery, Crumbs. (you, 2026-12-01)`,
	);
	const crowd = noteOf(
		"People and things.md",
		["- **Crumbs** (company; also: bakery): sells bread. (file, 2026-11-12)", ...many].join("\n"),
	);
	const world = worldOf([about, bakery, tea, crowd], "You");
	for (const [width, height] of [
		[690, 740],
		[661, 674],
		[1_000, 500],
		[360, 400],
	] as const) {
		const whole = layoutOf(world, undefined, width, height);
		assert.equal(whole.spots.length, 43);
		const one = layoutOf(world, world.places.get("bakery"), width, height);
		assert.equal(one.spots.length, 41);
		const boxes = one.spots
			.filter(({ blocks }) => blocks === undefined)
			.flatMap(({ label }) => (label === undefined ? [] : [label]))
			.map(({ text, x, y }) => [x - text.length * 3.4, y - 12, x + text.length * 3.4, y] as const);
		for (const [at, a] of boxes.entries()) {
			assert.ok(a[0] >= 0 && a[2] <= width);
			for (const b of boxes.slice(at + 1))
				assert.ok(a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1], "two names overlap");
		}
		for (const { x, y } of [...whole.spots, ...one.spots]) assert.ok(x > 0 && x < width && y > 0 && y < height);
	}
	assert.equal(layoutOf(worldOf([], "You"), undefined, 600, 600).spots.length, 0);
});
