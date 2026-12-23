// The few of Vitest's matchers ohmydsh's own tests use, over Node's assert, so those tests run here as they were.
import assert from "node:assert/strict";

type Matchers = {
	toBe(expected: unknown): void;
	toEqual(expected: unknown): void;
	toMatchObject(expected: object): void;
	toMatch(expected: RegExp): void;
	toContain(expected: string): void;
	toHaveLength(length: number): void;
	toHaveProperty(name: string): void;
	toBeUndefined(): void;
	toBeNull(): void;
	toBeLessThan(than: number): void;
};

/** What `value` is held against (see the file's head); `not` turns each around. */
export function expect(value: unknown): Matchers & { readonly not: Matchers } {
	const matchers = (holds: (ok: () => void) => void): Matchers => ({
		toBe: (expected) => holds(() => assert.equal(value, expected)),
		toEqual: (expected) => holds(() => assert.deepEqual(value, expected)),
		toMatchObject: (expected) => holds(() => assert.partialDeepStrictEqual(value, expected)),
		toMatch: (expected) => holds(() => assert.match(value as string, expected)),
		toContain: (expected) => holds(() => assert.ok((value as string).includes(expected), `${value} has ${expected}`)),
		toHaveLength: (length) => holds(() => assert.equal((value as { length: number } | null)?.length, length)),
		toHaveProperty: (name) => holds(() => assert.ok(name in (value as object), `has ${name}`)),
		toBeUndefined: () => holds(() => assert.equal(value, undefined)),
		toBeNull: () => holds(() => assert.equal(value, null)),
		toBeLessThan: (than) => holds(() => assert.ok((value as number) < than, `${value} < ${than}`)),
	});
	return { ...matchers((ok) => ok()), not: matchers((ok) => assert.throws(ok)) };
}
