// The few names every part of Content shares, the page too: nothing here needs a server.

/** Where the agent of the day can look. */
export const PLACES_TO_LOOK = ["web", "page", "x", "radar"] as const;
export type Where = (typeof PLACES_TO_LOOK)[number];

/** The forms of a picture: wide for both platforms, tall for LinkedIn. */
export const SIZES = { wide: [1600, 900], tall: [1080, 1350] } as const;
export type Size = keyof typeof SIZES;

/** The names of the tools, as the agents call them. */
export const TOOLS = {
	look: "content_look",
	idea: "content_idea",
	draw: "content_draw",
	rule: "content_rule",
} as const;

/** How many ideas a day has. */
export const IDEAS_MAX = 3;
