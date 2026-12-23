// Takes out what looks like a secret or someone's address before a text leaves this laptop. The known forms of keys
// alone miss some, such as a client secret, a token in a sentence or a short password. So whatever a word like password
// announces goes too, and so does any long random text.

const MASK = "[removed]";

/** Keys by their known beginnings. */
const KNOWN =
	/\b(?:sk|pk|rk|ghp|gho|ghu|ghs|github_pat|glpat|xox[abeoprs]|AKIA|ASIA|AIza|GOCSPX|ya29|npm|hf|lin_api|whsec|eyJ)[-_A-Za-z0-9.]{12,}/g;

/** A name and password in an address, `postgres://name:password@host`. */
const IN_ADDRESS = /(:\/\/[^\s/:@]*:)[^\s/@]+(?=@)/g;

/** The words that announce a secret: a password, which may be any word, and a key, which looks like none. */
const PASSWORD = `(?:[A-Za-z0-9]+[_-])*(?:pass(?:word|code|phrase|wd)?s?|pwd|wachtwoord(?:en)?|pin(?:[ -]?code)?)`;
const KEY = `(?:[A-Za-z0-9]+[_-])*(?:tokens?|secrets?|keys?|bearer|credentials?)`;
/** What stands between the word and the secret: a sign, with or without quotes, or a few words up to `is`. */
const SIGN = String.raw`["'\`]?\s*(?:[:=]|=>)\s*["'\`]?`;
const IS = String.raw`(?:\s+(?!is\b|was\b)[^\s.!?]+){0,6}?\s+(?:is|was|to)\s+(?:now\s+|set\s+to\s+)?["'\`]?`;
const VALUE = String.raw`([^\s"'\`,;)\]}]{3,})`;

const SIGNED = new RegExp(`\\b(${PASSWORD}|${KEY})(${SIGN})${VALUE}`, "gi");
const SAID = new RegExp(`\\b(${PASSWORD}|${KEY})(${IS})${VALUE}`, "gi");
const BESIDE = new RegExp(`\\b(${PASSWORD}|${KEY})(\\s+["'\`]?)${VALUE}`, "gi");

/** A password that is an ordinary word is one only when it isn't a word a sentence goes on with. */
const GOES_ON =
	/^(?:a|an|the|that|this|these|those|not|no|too|to|in|on|at|for|from|by|with|of|as|so|if|when|where|what|which|who|how|why|and|or|but|it|its|his|her|my|your|our|their|there|here|now|still|also|only|always|never|just|wrong|right|correct|incorrect|missing|needed|required|optional|stored|saved|kept|set|shown|hidden|encrypted|expired|invalid|valid|being|been|one|weak|strong|short|long|empty|the same|het|een|de|niet|in de|fout|goed|nodig|field|screen|page|reset|manager|store|launch)[.!?]?$/i;
const PLAIN = /^[\p{L}]+[.!?:]?$/u;

const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const MAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const PHONE = /\+\d[\d ()-]{7,}\d/g;
const LONG = /[A-Za-z0-9_+=-]{20,}/g;

const isPassword = (word: string): boolean => new RegExp(`^${PASSWORD}$`, "i").test(word);

/** `text` without what looks like a secret, an email address or a phone number. */
export function masked(text: string): string {
	return text
		.replace(KNOWN, MASK)
		.replace(IN_ADDRESS, `$1${MASK}`)
		.replace(SIGNED, (whole, word: string, between: string, value: string) =>
			value.startsWith(MASK) || GOES_ON.test(value) || (PLAIN.test(value) && !isPassword(word))
				? whole
				: `${word}${between}${MASK}`,
		)
		.replace(SAID, (whole, word: string, between: string, value: string) =>
			value.startsWith(MASK) || GOES_ON.test(value) || (PLAIN.test(value) && !isPassword(word))
				? whole
				: `${word}${between}${MASK}`,
		)
		.replace(BESIDE, (whole, word: string, between: string, value: string) =>
			PLAIN.test(value) || !/\d/.test(value) || /^[\d.,:-]+$/.test(value) ? whole : `${word}${between}${MASK}`,
		)
		.replace(UUID, MASK)
		.replace(MAIL, "[address]")
		.replace(PHONE, "[number]")
		.replace(LONG, (long) => (random(long) ? MASK : long));
}

/** Whether a long text looks made by a machine: letters and digits that change too often to be words or dates. */
function random(text: string): boolean {
	if (!/\d/.test(text) || !/[A-Za-z]/.test(text)) return false;
	const runs = text.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? [];
	return runs.reduce((sum, { length }) => sum + length, 0) / runs.length < 3.2;
}

/** Whether `text` is worth a lookup: more than a go-ahead, and more than a secret. */
export function worthLooking(text: string): boolean {
	const left = masked(text).replaceAll(MASK, "").trim();
	if (left.length < 15) return false;
	return !/^(?:ok(?:ay)?|yes|yep|sure|great|good|perfect|alright|continue|go|go ahead|proceed|do it|thanks|thank you|please|and|then|with it|that|now|you can|i approve|approved|looks|[\s,.!])+$/i.test(
		left,
	);
}
