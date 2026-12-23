// Paths and patterns as a change's folder spells them, for the server and the page alike.

/** Whether `file` is one `output` names: a path, or a pattern with `*` and `**`. */
export function matches(output: string, file: string): boolean {
	const pattern = output
		.split(/(\*\*\/|\*)/)
		.map((part) =>
			part === "**/" ? "(?:.*/)?" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
		)
		.join("");
	return new RegExp(`^${pattern}$`).test(file);
}

/** The last name of `path`. */
export function nameOf(path: string): string {
	return path.split("/").findLast((name) => name !== "") ?? path;
}
