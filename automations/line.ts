// The first line of an answer as plain text, for the log: Markdown's signs, HTML and links go, their words stay. It is
// a line to recognise a run by, never the answer.

/** The longest line. */
const LONGEST = 200;
/** How much of an answer, and of one line of it, is looked at. */
const LOOKED_AT = 20_000;
const LINE_AT = 1_000;

/** The first line of `answer` that has words, plain, at most `LONGEST` characters (`""`: none). */
export function firstLine(answer: string): string {
	const text = answer.slice(0, LOOKED_AT).replace(/<!--[\s\S]*?(-->|$)/g, " ");
	let fenced = false;
	let code = "";
	for (const raw of text.split(/\r?\n/)) {
		if (/^\s*(```|~~~)/.test(raw)) {
			fenced = !fenced;
			continue;
		}
		const line = fenced ? raw.trim() : plain(raw.slice(0, LINE_AT));
		if (!/[\p{L}\p{N}]/u.test(line)) continue;
		if (!fenced) return cut(line);
		// Code is only the line where nothing is said around it.
		code ||= line;
	}
	return cut(code);
}

/** Where an escaped sign waits while the others go: a private character per sign. */
const SIGNS = "\\`*_{}[]()#+-.!|~>";
const ESCAPED = 0xe000;

function plain(line: string): string {
	return line
		.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (_all, sign: string) =>
			String.fromCharCode(ESCAPED + SIGNS.indexOf(sign)),
		)
		.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?)?/, "")
		.replace(/!?\[([^\]]*)\]\((?:[^()\\]|\\.|\([^()]*\))*\)/g, "$1")
		.replace(/!?\[([^\]]+)\]\[[^\]]*\]/g, "$1")
		.replace(/<((?:https?|mailto):[^>\s]+)>/g, "$1")
		.replace(/<\/?[a-zA-Z][^>]*>/g, "")
		.replace(/^\s*\||\|\s*$/g, "")
		.replace(/\s*\|\s*/g, " · ")
		.replace(/(\*\*|__|~~|`+)(.+?)\1/g, "$2")
		.replace(/(^|[^\p{L}\p{N}*])\*(?!\s)([^*]+?)\*(?![\p{L}\p{N}])/gu, "$1$2")
		.replace(/(^|[^\p{L}\p{N}_])_(?!\s)([^_]+?)_(?![\p{L}\p{N}])/gu, "$1$2")
		.replace(/[\ue000-\ue011]/g, (kept) => SIGNS[kept.charCodeAt(0) - ESCAPED]!)
		.replace(/\s+/g, " ")
		.trim();
}

function cut(line: string): string {
	if (line.length <= LONGEST) return line;
	// Never half a character.
	return `${line
		.slice(0, LONGEST - 1)
		.replace(/[\uD800-\uDBFF]$/, "")
		.trimEnd()}…`;
}
