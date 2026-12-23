// Small sRGB toolkit: parse, mix, contrast. From ohmydsh's packages/theme (MIT, Superdao).

type Rgb = readonly [number, number, number];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Whether `value` is `#rgb` or `#rrggbb`, the only colours Omarchy's palettes hold. */
export function isHex(value: unknown): value is string {
	return typeof value === "string" && HEX.test(value);
}

function parse(value: string): Rgb {
	const digits = value.slice(1);
	const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
	const at = (start: number) => Number.parseInt(full.slice(start, start + 2), 16);
	return [at(0), at(2), at(4)];
}

function toHex(channels: Rgb): string {
	const pair = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, "0");
	return `#${channels.map(pair).join("")}`;
}

/** `value` as `#rrggbb`. */
export const normal = (value: string): string => toHex(parse(value));

/** `amount` (0 to 1) of `b` in `a`. */
export function mix(a: string, b: string, amount: number): string {
	const [r, g, bl] = parse(a);
	const [r2, g2, b2] = parse(b);
	const of = (x: number, y: number) => x * (1 - amount) + y * amount;
	return toHex([of(r, r2), of(g, g2), of(bl, b2)]);
}

/** `color` at `opacity` (0 to 1). */
export const alpha = (color: string, opacity: number): string => `rgba(${parse(color).join(", ")}, ${opacity})`;

function luminance(color: string): number {
	const [r, g, b] = parse(color).map((channel) => {
		const s = channel / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `color` moved towards `toward` no further than it takes to have `min` contrast on every one of `grounds`. */
export function readable(color: string, grounds: readonly string[], min: number, toward: string): string {
	for (let step = 0; step < 20; step++) {
		const next = mix(color, toward, step / 20);
		if (grounds.every((ground) => contrast(next, ground) >= min)) return next;
	}
	return toward;
}

/** A colour's hue in degrees and its saturation, 0 to 1. */
export function hueOf(color: string): { readonly hue: number; readonly saturation: number } {
	const [r, g, b] = parse(color).map((channel) => channel / 255) as [number, number, number];
	const max = Math.max(r, g, b);
	const range = max - Math.min(r, g, b);
	if (range === 0) return { hue: 0, saturation: 0 };
	const sector = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
	return { hue: sector * 60, saturation: range / max };
}
