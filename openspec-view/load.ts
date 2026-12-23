// A value the page asks the server for: asked once per key and stamp (a change's, which differs once a file of it did),
// and remembered while its project is held, so a tab opened again shows at once instead of an empty page. While a newer
// one loads the one before stays, and one that says the same stays the same value, so nothing is drawn again for it.

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";

/** What was answered: nothing yet, a value, or why not. */
export type Loaded<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly value: T }
	| { readonly kind: "failed"; readonly error: string };

/** An answer kept: what it was asked for, and as text, to tell a new one that says the same. */
type Kept = { readonly stamp: string; readonly text: string; readonly loaded: Loaded<unknown> };

/** The answers kept of a project, the longest unused first, and how many parts of the page show each. */
type Answers = { readonly by: Map<string, Kept>; readonly shown: Map<string, number> };

/** What each project's methods answered; gone with the hold the methods are of. */
const kept = new WeakMap<object, Answers>();

/** The most answers kept of a project that nothing shows now: a change's files and a few more. */
const UNUSED_MAX = 24;

/** The answers kept of `owner`. */
function keptOf(owner: object): Answers {
	let of = kept.get(owner);
	if (of === undefined) {
		of = { by: new Map(), shown: new Map() };
		kept.set(owner, of);
	}
	return of;
}

/** Counts one part more (or less) showing `key`; of what none shows, only the latest `UNUSED_MAX` stay. */
function show({ by, shown }: Answers, key: string, more: 1 | -1): void {
	const now = (shown.get(key) ?? 0) + more;
	if (now > 0) shown.set(key, now);
	else shown.delete(key);
	const unused = [...by.keys()].filter((each) => !shown.has(each));
	for (const each of unused.slice(0, Math.max(0, unused.length - UNUSED_MAX))) by.delete(each);
}

/** What `load` answers for `key` (none: nothing is asked); asked again when `stamp` differs from the answer kept. */
export function useLoad<T>(
	owner: object,
	key: string | undefined,
	stamp: string,
	load: (ctx: Context) => Promise<T>,
): Loaded<T> {
	const action = useAction();
	const [, drawAgain] = useState(0);
	const ask = useEffectEvent((signal: AbortSignal) => action.overlap((ctx) => load(withAbortSignal(signal, ctx))));
	// Before the asking, so what is shown is never dropped.
	useEffect(() => {
		if (key === undefined) return;
		const of = keptOf(owner);
		show(of, key, 1);
		return () => show(of, key, -1);
	}, [owner, key]);
	useEffect(() => {
		if (key === undefined) return;
		const of = keptOf(owner).by;
		if (of.get(key)?.stamp === stamp) return;
		const aborted = new AbortController();
		void ask(aborted.signal).then((result) => {
			if (aborted.signal.aborted || (result.kind !== "done" && result.kind !== "failed")) return;
			const before = of.get(key);
			const loaded: Loaded<T> =
				result.kind === "done" ? { kind: "ready", value: result.value } : { kind: "failed", error: result.error };
			const text = JSON.stringify(loaded);
			const same = before?.text === text;
			of.delete(key);
			// A failure is asked again the next time it is looked at.
			of.set(key, { stamp: result.kind === "done" ? stamp : FAILED, text, loaded: same ? before.loaded : loaded });
			if (!same) drawAgain((count) => count + 1);
		});
		return () => aborted.abort();
	}, [owner, key, stamp]);
	// The key names what is asked, always by the same method: its answer is a `T`.
	return key === undefined ? LOADING : ((keptOf(owner).by.get(key)?.loaded as Loaded<T> | undefined) ?? LOADING);
}

const LOADING = { kind: "loading" } as const;

/** A failure's stamp: no change has it. */
const FAILED = "failed";
