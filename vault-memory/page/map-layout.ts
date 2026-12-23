// Where everything on the map stands: circles with their memories as blocks inside, dots around them, and names that never
// lie on top of each other. Numbers only, so it can be tested without a page.

import type { Memory, Place, World } from "./world.ts";

export type Block = {
	readonly memory: Memory;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
};
export type Label = { readonly text: string; readonly x: number; readonly y: number; readonly size: number };

/** A place on the map: a circle with blocks, or a dot. */
export type Spot = {
	readonly place: Place;
	readonly x: number;
	readonly y: number;
	readonly r: number;
	readonly blocks: readonly Block[] | undefined;
	readonly label: Label | undefined;
};

export type Layout = {
	readonly width: number;
	readonly height: number;
	/** What the lines come from. */
	readonly middle: Spot | undefined;
	readonly spots: readonly Spot[];
	/** Whether every dot is too close to the next for a name. */
	readonly small: boolean;
};

type Box = readonly [number, number, number, number];

/** Below this width dots have no names: a list beside the map has them. */
const SMALL = 560;

const radius = (count: number, scale: number): number => scale * (13 + Math.sqrt(count) * 4.6);
const dotSize = (place: Place): number => 3.4 + Math.min(6, Math.sqrt(place.memories.length) * 1.3);

/** The blocks of `memories` in a circle around `x`, `y`. */
function packed(memories: readonly Memory[], x: number, y: number, scale: number): Block[] {
	const w = 4.4 * scale;
	const h = 7 * scale;
	const stepX = w + 2 * scale;
	const stepY = h + 2.2 * scale;
	const reach = Math.ceil(Math.sqrt(memories.length)) + 2;
	const cells: (readonly [number, number])[] = [];
	for (let row = -reach; row <= reach; row++)
		for (let column = -reach; column <= reach; column++) cells.push([column * stepX, row * stepY]);
	const near = cells
		.sort((one, other) => Math.hypot(...one) - Math.hypot(...other))
		.slice(0, memories.length)
		.sort((one, other) => one[1] - other[1] || one[0] - other[0]);
	return memories.map((memory, at) => ({ memory, x: x + near[at]![0] - w / 2, y: y + near[at]![1] - h / 2, w, h }));
}

/** Places `world` in `width` by `height`: the whole of it, or `middle` and what it is connected to. */
export function layoutOf(world: World, middle: Place | undefined, width: number, height: number): Layout {
	const small = width < SMALL;
	const scale = Math.max(0.56, Math.min(1.12, Math.min(width, height) / 690));
	const x = width / 2;
	const y = height / 2 + 6;
	return middle === undefined
		? whole(world, width, height, { small, scale, x, y })
		: one(middle, width, height, { small, scale, x, y });
}

type Frame = { readonly small: boolean; readonly scale: number; readonly x: number; readonly y: number };

function whole(world: World, width: number, height: number, { small, scale, x, y }: Frame): Layout {
	const { projects, self, around } = world;
	const spots: Spot[] = [];
	const widest = radius(Math.max(1, ...projects.map(({ memories }) => memories.length)), scale);
	const reachX = width / 2 - widest * 0.9 - (small ? 14 : 46);
	const reachY = height / 2 - widest - 46 * scale;
	for (const [index, place] of projects.entries()) {
		const angle = -Math.PI / 2 + (index * 2 * Math.PI) / projects.length;
		const at = { x: x + Math.cos(angle) * reachX, y: y + Math.sin(angle) * reachY };
		const r = radius(place.memories.length, scale);
		const things = around.get(place.id) ?? [];
		let done = 0;
		let ring = 0;
		while (done < things.length) {
			const out = r + (11 + ring * 13) * scale + 2;
			const fits = Math.max(1, Math.floor((2 * Math.PI * out) / (13.5 * scale)));
			const here = Math.min(fits, things.length - done);
			for (let turn = 0; turn < here; turn++, done++) {
				const own =
					angle + (here < 5 ? (turn - (here - 1) / 2) * ((20 * scale) / out) : (turn * 2 * Math.PI) / here);
				spots.push({
					place: things[done]!,
					x: at.x + Math.cos(own) * out,
					y: at.y + Math.sin(own) * out,
					r: Math.min(5.2, dotSize(things[done]!)) * scale,
					blocks: undefined,
					label: undefined,
				});
			}
			ring++;
		}
		const below = ring > 0 && (things.length > 4 || Math.sin(angle) > 0.3) ? (ring * 13 + 7) * scale : 0;
		const label = { text: place.name, x: at.x, y: at.y + r + below + 17, size: small ? 13 : 15 };
		spots.push({ place, ...at, r, blocks: packed(place.memories, at.x, at.y, scale), label });
	}
	if (self === undefined) return { width, height, middle: undefined, spots, small };
	const r = radius(self.memories.length, scale * 1.15);
	const mid: Spot = {
		place: self,
		x,
		y,
		r,
		blocks: packed(self.memories, x, y, scale * 1.15),
		label: { text: self.name, x, y: y + r + 18, size: small ? 14 : 16 },
	};
	return { width, height, middle: mid, spots: [...spots, mid], small };
}

function one(place: Place, width: number, height: number, { small, scale, x, y }: Frame): Layout {
	const r = radius(place.memories.length, scale * 1.35);
	const wide = place.name.length * 4.6;
	const mid: Spot = {
		place,
		x,
		y,
		r,
		blocks: packed(place.memories, x, y, scale * 1.35),
		label: { text: place.name, x, y: y + r + 19, size: 16 },
	};
	const taken: Box[] = [
		[x - r * 0.7, y - r, x + r * 0.7, y + r],
		[x - r, y - r * 0.6, x + r, y + r * 0.6],
		[x - wide, y + r + 4, x + wide, y + r + 24],
	];
	const { near } = place;
	const rings = small ? (near.length > 10 ? 2 : 1) : near.length > 24 ? 3 : near.length > 10 ? 2 : 1;
	const share = [[1], [0.36, 0.64], [0.2, 0.34, 0.46]][rings - 1]!;
	const from = r + 34;
	const reachX = Math.max(from, width / 2 - (small ? 34 : 66));
	const reachY = Math.max(from, height / 2 - 44);
	const spots: Spot[] = [];
	let done = 0;
	for (let ring = 0; ring < rings; ring++) {
		const here = ring === rings - 1 ? near.length - done : Math.round(near.length * share[ring]!);
		const out = rings === 1 ? 0.72 : (ring / (rings - 1)) * 0.98 + 0.02;
		for (let turn = 0; turn < here; turn++, done++) {
			const angle =
				-Math.PI / 2 + ((turn + (ring % 2 === 1 ? 0.5 : 0)) * 2 * Math.PI) / here + (ring === 2 ? 0.1 : 0);
			const at = {
				x: x + Math.cos(angle) * (from + (reachX - from) * out),
				y: y + Math.sin(angle) * (from + (reachY - from) * out),
			};
			const other = near[done]!;
			if (other.kind === "thing") {
				const size = dotSize(other);
				const label = small && near.length > 8 ? undefined : free(other.name, at.x, at.y, size, width, taken);
				spots.push({ place: other, ...at, r: size, blocks: undefined, label });
			} else {
				const size = radius(other.memories.length, scale * 0.62);
				const label = { text: other.name, x: at.x, y: at.y + size + 15, size: small ? 13 : 14 };
				taken.push(boxOf(label));
				spots.push({
					place: other,
					...at,
					r: size,
					blocks: packed(other.memories, at.x, at.y, scale * 0.62),
					label,
				});
			}
		}
	}
	return { width, height, middle: mid, spots: [...spots, mid], small };
}

const boxOf = ({ text, x, y }: Label): Box => {
	const half = text.length * 3.4 + 3;
	return [x - half, y - 12, x + half, y + 3];
};

/** A name's place that is free: below its dot, else above, else shorter; none when it fits nowhere. */
function free(name: string, x: number, y: number, r: number, width: number, taken: Box[]): Label | undefined {
	for (const most of [18, 12, 8])
		for (const at of [y + r + 14, y - r - 6]) {
			const text = name.length > most ? `${name.slice(0, most - 1).trim()}…` : name;
			const label: Label = { text, x, y: at, size: 13 };
			const box = boxOf(label);
			if (box[0] < 2 || box[2] > width - 2) continue;
			if (taken.some((each) => box[0] < each[2] && box[2] > each[0] && box[1] < each[3] && box[3] > each[1]))
				continue;
			taken.push(box);
			return label;
		}
	return undefined;
}
