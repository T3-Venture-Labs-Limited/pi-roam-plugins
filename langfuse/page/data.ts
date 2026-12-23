// What the page's parts read, and how numbers look.

import { type PersonId, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useHeld, useMe, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { Pages } from "../contract.ts";
import { messages } from "../messages.ts";
import { OwnHealth } from "../own.ts";

/** The owner, when the page is theirs. */
export function useOwner(): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && me.owner ? me.person : undefined;
}

const DAY = 24 * 60 * 60 * 1000;
const LINK = ["link"] as const;

/** Langfuse's page of the project; `undefined` where it can't be reached: it is on the laptop alone. */
export function useLangfuse(owner: boolean): string | undefined {
	const here = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
	const hold = useHeld(OwnHealth, owner && here ? {} : undefined, LINK);
	const link = hold.kind === "ready" ? hold.held.data.link : "";
	return link === "" ? undefined : link;
}

/** The page's thing, once it is there. */
export function usePage() {
	const found = useSelection(Pages, { workspace: PI_WORKSPACE });
	return found.kind === "ready" ? found.rows[0] : undefined;
}

/** Numbers in the reader's language. */
export function useNumbers() {
	const { t, locale } = useMessages(messages);
	return useMemo(() => {
		const count = (n: number) => Math.round(n).toLocaleString(locale);
		const money = (n: number) =>
			n > 0 && n < 0.01
				? `<${(0.01).toLocaleString(locale, { style: "currency", currency: "USD" })}`
				: n.toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: n >= 100 ? 0 : 2 });
		const share = (n: number) => n.toLocaleString(locale, { style: "percent" });
		const seconds = (ms: number) =>
			(ms / 1000).toLocaleString(locale, {
				minimumFractionDigits: ms < 9_950 ? 1 : 0,
				maximumFractionDigits: ms < 9_950 ? 1 : 0,
			});
		const large = (n: number) => n.toLocaleString(locale, { notation: "compact", maximumFractionDigits: 1 });
		const time = (ms: number) => {
			const all = Math.round(ms / 1000);
			return all < 60 ? t("seconds", count(all)) : t("minutes", count(Math.floor(all / 60)), count(all % 60));
		};
		const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: "numeric", month: "long" });
		const when = (at: number) =>
			new Date(at).toLocaleString(locale, { weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
		const week = (from: number) =>
			new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).formatRange(
				from + DAY / 2,
				from + 6.5 * DAY,
			);
		const weekday = (at: number) => new Date(at).toLocaleDateString(locale, { weekday: "short" });
		const date = (at: number) => new Date(at).toLocaleDateString(locale, { day: "numeric" });
		return { count, money, share, seconds, large, time, day, when, week, weekday, date };
	}, [t, locale]);
}
