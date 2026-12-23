// The end of a remembered line: who said it and when. Imports nothing, so the page reads it too.

/** `(you, 2026-12-14)` or `(file, 2026-12-10)` at a line's end. */
export const ORIGIN = /\((you|file), (\d{4}-\d{2}-\d{2})\)\s*$/;

/** A line's text without it. */
export const withoutOrigin = (text: string): string => text.replace(ORIGIN, "").trim();
