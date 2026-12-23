// The page's words for times and places.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { messages } from "../messages.ts";
import { MAILBOXES, type PlaceId } from "../places/types.ts";
import type { Channel } from "../sides.ts";

const MINUTE = 60_000;

/** Now, told again every half minute. */
export function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), MINUTE / 2);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** How long ago a time was, short: `5 h`, `2 d`. */
export function useSince(): (at: number) => string {
	const { t, locale } = useMessages(messages);
	const now = useNow();
	return useCallback(
		(at: number) => {
			const minutes = Math.max(0, Math.floor((now - at) / MINUTE));
			if (minutes < 1) return t("now");
			if (minutes < 60) return t("minutes", minutes.toLocaleString(locale));
			const hours = Math.floor(minutes / 60);
			if (hours < 24) return t("hours", hours.toLocaleString(locale));
			return t("days", Math.floor(hours / 24).toLocaleString(locale));
		},
		[now, t, locale],
	);
}

/** A time of day, with the day when it isn't today. */
export function useClock(): (at: number) => string {
	const { locale } = useMessages(messages);
	const now = useNow();
	return useCallback(
		(at: number) => {
			const date = new Date(at);
			const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
			if (new Date(now).toDateString() === date.toDateString()) return time;
			const week = now - at < 6 * 24 * 60 * MINUTE;
			const day = week
				? date.toLocaleDateString(locale, { weekday: "short" })
				: date.toLocaleDateString(locale, { day: "numeric", month: "short" });
			return `${day} ${time}`;
		},
		[now, locale],
	);
}

/** A day and time to come, whole: `Wed, 13 Jan, 15:00`. */
export function useWhen(): (at: number) => string {
	const { locale } = useMessages(messages);
	return useCallback(
		(at: number) =>
			new Date(at).toLocaleString(locale, {
				weekday: "short",
				day: "numeric",
				month: "short",
				hour: "2-digit",
				minute: "2-digit",
				hourCycle: "h23",
			}),
		[locale],
	);
}

/** A channel's name. */
export function useChannelName(): (channel: Channel) => string {
	const { t } = useMessages(messages);
	return useCallback((channel: Channel) => t(channel), [t]);
}

/** A place's name: a mailbox is its address. */
export function usePlaceName(): (place: PlaceId) => string {
	const { t } = useMessages(messages);
	return useCallback(
		(place: PlaceId) =>
			(MAILBOXES as readonly string[]).includes(place)
				? place
				: t(place as Exclude<PlaceId, (typeof MAILBOXES)[number]>),
		[t],
	);
}
