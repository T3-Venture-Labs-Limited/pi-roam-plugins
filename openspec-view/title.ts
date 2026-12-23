// A change's name as people read it: `dev-42-search-filters` is DEV-42, "Search filters".

/** Words written in capitals. */
const CAPITALS = new Set(["ai", "api", "css", "faq", "html", "id", "pdf", "pr", "sms", "ui", "url", "ux"]);

/** A name taken apart: the issue's number at its start (`""`: none) and the rest as words. */
export type Title = { readonly id: string; readonly text: string };

/** Change name `name` as people read it. */
export function titleOf(name: string): Title {
	const match = /^([a-z][a-z0-9]*-\d+[a-z]?)-(.+)$/.exec(name);
	const words = (match?.[2] ?? name)
		.split("-")
		.filter((word) => word !== "")
		.map((word) => (CAPITALS.has(word) ? word.toUpperCase() : word))
		.join(" ");
	return { id: match?.[1]?.toUpperCase() ?? "", text: words.charAt(0).toUpperCase() + words.slice(1) };
}

/** Path `path` shortened for reading: the home folder as `~`. */
export function shortPath(path: string): string {
	return path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
}
