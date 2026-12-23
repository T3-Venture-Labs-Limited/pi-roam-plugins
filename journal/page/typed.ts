// What he types in a check-in, and how it reaches the server. His words are in this browser's storage from the first key
// until the server has them, so neither a failed send, a slow line, another tab nor a closed page loses any. The server
// counts versions: when another device was first, the two are put together, and nothing is overwritten.

import { arr, nullable, obj, type Static } from "@earendil-works/pi-roam/v1";
import { plugin, useAction, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Slot } from "../note.ts";
import { NOTHING_TYPED, type Today, Typed } from "../own.ts";
import type { HeldToday } from "./data.ts";

const journalWeb = plugin("superdao.journal");

/**
 * What the server doesn't have yet of a check-in, and what he began from. `sents`: what was sent without a word back; it
 * may have arrived, and is then his own and no other device's.
 */
const Unsent = obj({ base: Typed, sents: arr(Typed), typed: Typed });
type Unsent = Static<typeof Unsent>;
const Unsents = journalWeb.pageSlot<{ base: Typed; sents: Typed[]; typed: Typed } | null>("unsent", {
	initial: null,
	stored: { version: 1, schema: nullable(Unsent), evict: "last" },
});

/** Whether something of check-in `slot` of `day` is on its way to the server. */
export const useIsTyping = (day: string, slot: Slot): boolean => usePageSlot(Unsents, `${day} ${slot}`)[0] !== null;

/** How long after his last key it is sent, and how soon a failed send is tried again. */
const KEEP_MS = 600;
const AGAIN_MS = 4_000;
/** How often finishing starts over because another device was first. */
const FINISH_TRIES = 3;

const TEXTS = ["answer", "line"] as const;

/**
 * `mine` and `theirs`, both begun from `base`, as one: what only one of them changed is taken, and of a text both changed
 * both stay.
 */
export function together(base: Typed, mine: Typed, theirs: Typed): Typed {
	const merged: Record<string, unknown> = { ...theirs };
	for (const key of Object.keys(mine) as (keyof Typed)[]) {
		if (mine[key] === base[key]) continue;
		merged[key] = mine[key];
		if (theirs[key] === base[key] || theirs[key] === mine[key]) continue;
		const text = TEXTS.find((name) => name === key);
		if (text === undefined) continue;
		const [a, b] = [theirs[text].trim(), mine[text].trim()];
		merged[key] = a.includes(b) ? a : b.includes(a) ? b : `${a}\n${b}`;
	}
	// Every field comes from a `Typed`.
	const both = merged as Typed;
	// The other device finished, and his words here aren't in the note yet: he is asked to finish, never told it is saved.
	return both.step === "done" && !same({ ...both, step: "" }, { ...theirs, step: "" })
		? { ...both, step: mine.step }
		: both;
}

const same = (a: Typed, b: Typed): boolean => (Object.keys(a) as (keyof Typed)[]).every((key) => a[key] === b[key]);

/** What is unsent and `theirs`, the server's, as one. */
const joinedWith = ({ base, sents, typed }: Unsent, theirs: Typed): Typed =>
	sents.some((sent) => same(sent, theirs)) ? typed : together(base, typed, theirs);

/** How many sends without a word back are remembered. */
const SENTS_MAX = 20;
/** A version no check-in has: the server then says which one it has. */
const NO_VERSION = -1;
/** How often a leftover is put together with what is there before it waits for the next opening. */
const LEFTOVER_TRIES = 3;

/** Sends what an earlier visit left unsent of check-in `slot` of `day`, and shows nothing. */
export function Leftover({ held, day, slot }: { readonly held: HeldToday; readonly day: string; readonly slot: Slot }) {
	const { overlap } = useAction(held);
	const [unsent, setUnsent] = usePageSlot(Unsents, `${day} ${slot}`);
	const busy = useRef(false);
	const latest = useRef(unsent);
	const gone = useRef(false);
	useEffect(() => {
		latest.current = unsent;
	});
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
		};
	}, []);
	useEffect(() => {
		if (unsent === null || busy.current) return;
		busy.current = true;
		void (async () => {
			let from = NO_VERSION;
			let theirs: Typed | null = null;
			for (let tried = 0; tried < LEFTOVER_TRIES; tried++) {
				const now = latest.current;
				// Back on the screen: that one sends.
				if (gone.current || now === null) return;
				const sent: Typed = theirs === null ? now.typed : joinedWith(now, theirs);
				const at = from;
				if (at !== NO_VERSION)
					setUnsent((all) => (all === null ? null : { ...all, sents: [...all.sents, sent].slice(-SENTS_MAX) }));
				const result = await overlap((ctx) => held.plain.typed({ day, slot, typed: sent, from: at }, ctx));
				if (result.kind === "failed" || result.value.kind === "failed") return;
				if (result.value.kind === "done")
					return setUnsent((all) => (all !== null && same(all.typed, now.typed) ? null : all));
				from = result.value.version;
				theirs = result.value.typed;
			}
		})().finally(() => {
			busy.current = false;
		});
	}, [unsent, setUnsent, overlap, held, day, slot]);
	return null;
}

/** What he typed in check-in `slot` of `today`, and the ways it changes. */
export function useTyped(held: HeldToday, today: Today, slot: Slot) {
	const { day } = today;
	const { typed: there, version } = today[slot];
	const { overlap } = useAction(held);
	const [unsent, setUnsent] = usePageSlot(Unsents, `${day} ${slot}`);
	const [start] = useState<Typed>(() => ({ ...NOTHING_TYPED, short: today.weekend }));
	const theirs = there ?? start;
	const known = useRef<{ version: number; base: Typed; sents: Typed[]; mine: Typed; dirty: boolean }>(undefined);
	known.current ??= {
		version,
		base: theirs,
		sents: unsent?.sents ?? [],
		mine: unsent === null ? theirs : joinedWith(unsent, theirs),
		dirty: unsent !== null,
	};
	const gone = useRef(false);
	const [typed, setTyped] = useState(known.current.mine);
	/** The last send failed: said, and tried again. */
	const [stuck, setStuck] = useState(false);
	const sending = useRef<Promise<boolean>>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

	/** Keeps in the browser what the server doesn't have. */
	const keep = useCallback(() => {
		const { base, sents, mine, dirty } = known.current!;
		setUnsent(dirty ? { base, sents, typed: mine } : null);
	}, [setUnsent]);
	/** Takes up what the server has: another page's, or his own that arrived without a word back. */
	const takeUp = useCallback(
		(now: Typed, at: number) => {
			const mine = known.current!;
			if (mine.dirty) mine.mine = joinedWith({ base: mine.base, sents: mine.sents, typed: mine.mine }, now);
			else mine.mine = now;
			mine.base = now;
			mine.version = at;
			if (mine.dirty) {
				mine.dirty = !same(mine.mine, now);
				keep();
			}
			setTyped(mine.mine);
		},
		[keep],
	);
	/** The server has `sent`: only what he typed since is still unsent. */
	const arrived = useCallback(
		(sent: Typed, at: number) => {
			const mine = known.current!;
			mine.version = at;
			mine.base = sent;
			mine.dirty = !same(mine.mine, sent);
			setUnsent((before) =>
				before === null || same(before.typed, sent)
					? null
					: { base: sent, sents: before.sents, typed: before.typed },
			);
			setStuck(false);
		},
		[setUnsent],
	);
	const again = useRef<() => void>(() => undefined);
	/** Sends what is unsent; answers whether the server has it all. */
	const send = useCallback((): Promise<boolean> => {
		clearTimeout(timer.current);
		if (sending.current !== undefined) return sending.current;
		const mine = known.current!;
		if (!mine.dirty) return Promise.resolve(true);
		const sent = mine.mine;
		mine.sents = [...mine.sents, sent].slice(-SENTS_MAX);
		keep();
		sending.current = overlap((ctx) => held.plain.typed({ day, slot, typed: sent, from: mine.version }, ctx)).then(
			(result) => {
				sending.current = undefined;
				if (result.kind === "failed" || result.value.kind === "failed") {
					// A page that closed leaves it to the browser's copy.
					if (gone.current) return false;
					setStuck(true);
					clearTimeout(timer.current);
					timer.current = setTimeout(() => again.current(), AGAIN_MS);
					return false;
				}
				if (gone.current) {
					if (result.value.kind === "done")
						setUnsent((now) => (now !== null && same(now.typed, sent) ? null : now));
					return false;
				}
				if (result.value.kind === "changed") takeUp(result.value.typed ?? start, result.value.version);
				else arrived(sent, result.value.version);
				if (known.current!.dirty && !gone.current) again.current();
				return !known.current!.dirty;
			},
		);
		return sending.current;
	}, [overlap, held, day, slot, start, takeUp, arrived, keep, setUnsent]);
	useEffect(() => {
		again.current = () => void send();
	});

	// Another device went on: this page follows, and keeps what it hasn't sent.
	useEffect(() => {
		if (sending.current === undefined && version > known.current!.version) takeUp(theirs, version);
	}, [version, theirs, takeUp]);
	useEffect(() => {
		gone.current = false;
		// What an earlier visit left unsent goes now.
		again.current();
		const leave = () => again.current();
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("pagehide", leave);
			leave();
			gone.current = true;
			clearTimeout(timer.current);
		};
	}, []);

	const change = useCallback(
		(more: Partial<Typed>) => {
			const mine = known.current!;
			mine.mine = { ...mine.mine, ...more };
			mine.dirty = true;
			setTyped(mine.mine);
			keep();
			clearTimeout(timer.current);
			timer.current = setTimeout(() => again.current(), KEEP_MS);
		},
		[keep],
	);
	/** Writes it into the note; answers what went wrong (`""`: nothing). */
	const finish = useCallback(async (): Promise<string> => {
		clearTimeout(timer.current);
		await sending.current;
		clearTimeout(timer.current);
		const mine = known.current!;
		for (let tried = 1; ; tried++) {
			const sent: Typed = { ...mine.mine, step: "done" };
			mine.sents = [...mine.sents, sent].slice(-SENTS_MAX);
			if (mine.dirty) keep();
			const result = await overlap((ctx) => held.plain.finish({ day, slot, typed: sent, from: mine.version }, ctx));
			if (result.kind === "failed") return result.error;
			const { kind, why, version: at, typed: now } = result.value;
			if (kind === "failed") return why || "?";
			if (kind === "done") {
				mine.mine = sent;
				arrived(sent, at);
				setUnsent(null);
				setTyped(sent);
				return "";
			}
			// Another device was first: both go into the note.
			mine.dirty = true;
			takeUp(now ?? start, at);
			if (tried === FINISH_TRIES) return "Another device is writing too. Try again.";
		}
	}, [overlap, held, day, slot, start, takeUp, arrived, keep, setUnsent]);
	return { typed, change, finish, stuck };
}
