// How the page and the server name the same answer. The row under an answer isn't told its chat: only when the answer began
// and what it says. Pure, and the same on both sides (a page on his phone has no Web Crypto).

/** A short name of `text`, the same whatever its white space (cyrb53). */
export function answerKey(text: string): string {
	const words = text.replace(/\s+/g, " ").trim();
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < words.length; i++) {
		const code = words.charCodeAt(i);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, "0");
}
