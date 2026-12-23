// What the page reads, and its words for days.

import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { type Held, useAction, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useSyncExternalStore } from "react";
import { messages } from "../messages.ts";
import type { Outcome, OwnJournal } from "../own.ts";

/** Whether the page is the owner's. */
export function useOwner(): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && me.owner ? me.person : undefined;
}

export const TODAY_READ = ["today", "before"] as const;
export type HeldToday = Held<typeof OwnJournal, typeof TODAY_READ>;

export const BOARD_READ = ["board", "today"] as const;
export type HeldBoard = Held<typeof OwnJournal, typeof BOARD_READ>;

/** A day in words, `2026-12-22` as `Tuesday 22 December`; `short`: `22 Dec`. */
export function useDayName(): (day: string, short?: boolean) => string {
	const { locale } = useMessages(messages);
	return useCallback(
		(day: string, short = false) =>
			// The day itself, whatever zone the browser is in.
			new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : locale, {
				timeZone: "UTC",
				day: "numeric",
				month: short ? "short" : "long",
				...(short ? {} : { weekday: "long" }),
			}),
		[locale],
	);
}

/** A press on the server's object: answers what went wrong, in words (`""`: nothing). Presses may overlap. */
export function usePress(of: HeldToday | HeldBoard): (call: (ctx: Context) => Promise<Outcome>) => Promise<string> {
	const { overlap } = useAction(of);
	return useCallback(
		async (call) => {
			const result = await overlap(call);
			if (result.kind === "failed") return result.error;
			return result.value.kind === "failed" ? result.value.why || "?" : "";
		},
		[overlap],
	);
}

const isVisible = (): boolean => document.visibilityState !== "hidden";

/** Whether he can see the page now: it isn't behind another tab or a locked screen. */
export const useVisible = (): boolean =>
	useSyncExternalStore((changed) => {
		document.addEventListener("visibilitychange", changed);
		return () => document.removeEventListener("visibilitychange", changed);
	}, isVisible);
