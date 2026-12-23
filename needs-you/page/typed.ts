// What the page remembers in the browser: what he typed and hasn't saved, by conversation; the filter of each Inbox, also
// after a reload; and which tab and folded groups are open.

import { arr, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import type { Side } from "../sides.ts";

const inboxWeb = plugin("superdao.needs-you");

/** What he typed and hasn't saved, with the suggestion it began from. */
export type Typed = { readonly text: string; readonly from: string };

/**
 * What he typed, by what it is for: a conversation, a reason, a wish. A check, a new suggestion, another conversation or
 * a reload never takes it. His own words: they go last when the browser's storage is full.
 */
const Words = inboxWeb.pageSlot<{ text: string; from: string } | null>("words", {
	initial: null,
	stored: { version: 1, schema: union([obj({ text: str(), from: str() }), nul()]), evict: "last" },
});

/** What he typed for `of` (`null`: nothing), and how to change it. `from`: the suggestion that stands there. */
export function useTyped(of: string, from = ""): readonly [Typed | null, (next: string | null) => void, () => void] {
	const [typed, setTyped] = usePageSlot(Words, of);
	const set = useCallback(
		(next: string | null) =>
			setTyped((before) => (next === null || next === from ? null : { text: next, from: before?.from ?? from })),
		[setTyped, from],
	);
	/** Puts back what was there. */
	const back = useCallback(() => setTyped(typed), [setTyped, typed]);
	return [typed, set, back];
}

/** What he filters by: a channel (`""`: all), and one mailbox of Email (`""`: all). */
export type Filter = { readonly channel: string; readonly box: string };

const Filters = inboxWeb.pageSlot<{ channel: string; box: string }>("filter", {
	initial: { channel: "", box: "" },
	stored: { version: 1, schema: obj({ channel: str(), box: str() }) },
});

/** The filter of Inbox `side`, kept on this device. */
export const useFilter = (side: Side) => usePageSlot(Filters, side);

/** How he changed an idea's posts, by idea; an idea without an entry isn't being edited. */
export type Edits = { readonly x: readonly string[]; readonly linkedin: string };

const Edited = inboxWeb.pageSlot<{ x: string[]; linkedin: string } | null>("edits", {
	initial: null,
	stored: { version: 1, schema: union([obj({ x: arr(str()), linkedin: str() }), nul()]), evict: "last" },
});

/** His changes to idea `id` (`null`: he isn't editing it), and how to change them. */
export function useEdits(id: string): readonly [Edits | null, (next: Edits | null) => void] {
	const [edits, setEdits] = usePageSlot(Edited, id);
	const set = useCallback(
		(next: Edits | null) => setEdits(next === null ? null : { x: [...next.x], linkedin: next.linkedin }),
		[setEdits],
	);
	return [edits, set];
}

/** The tabs of the page. */
export type Tab = "reply" | "todo" | "skipped";

const Tabs = inboxWeb.pageSlot<Tab>("tab", { initial: "reply" });

/** The open tab of Inbox `side`: Back from a conversation finds it. */
export const useTab = (side: Side) => usePageSlot(Tabs, side);

/** The tabs of a Content page. */
export const CONTENT_TABS = ["review", "drafts", "scheduled", "rejected"] as const;
export type ContentTab = (typeof CONTENT_TABS)[number];

/** Its name changes with the tabs: a page that was open during an update keeps the value of the version before. */
export const ContentTabs = inboxWeb.pageSlot<ContentTab>("content-tab-2", { initial: "review" });

/** The open tab of the Content page of `side`; one this version doesn't have is the first. */
export const useContentTab = (side: Side): readonly [ContentTab, (next: ContentTab) => void] => {
	const [tab, setTab] = usePageSlot(ContentTabs, side);
	return [CONTENT_TABS.includes(tab) ? tab : CONTENT_TABS[0], setTab];
};

const Unfolded = inboxWeb.pageSlot<readonly string[]>("unfolded", { initial: [] });

/** The folded groups he opened in Inbox `side`. */
export const useUnfolded = (side: Side) => usePageSlot(Unfolded, side);
