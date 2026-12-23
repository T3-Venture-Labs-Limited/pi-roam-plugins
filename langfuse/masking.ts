// Takes out what looks like a secret or someone's address before a text is stored or leaves this laptop, and cuts long
// texts first: these patterns get slow on a very long text without spaces. From `vault-memory/masking.ts`, in two
// strengths. `stored`: for his own Langfuse on this laptop; hashes, ids and counts stay, as a claim may have to be checked
// with them. `sent`: for Jev; any long random text goes too.

export type Strength = "stored" | "sent";

const MASK = "[removed]";

/** Keys by their known beginnings. */
const KNOWN =
	/\b(?:sk|pk|rk|ghp|gho|ghu|ghs|github_pat|glpat|xox[abeoprs]|AKIA|ASIA|AIza|GOCSPX|ya29|npm|hf|lin_api|whsec|eyJ)[-_A-Za-z0-9.]{12,}/g;

/** A private key, whole or cut off. */
export const PRIVATE_KEY =
	/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g;

/** Between a name and its value, also in JSON within JSON: quotes, each behind any number of backslashes. */
const Q = String.raw`(?:\\{0,8}["'\`])?`;
const SIGN = String.raw`${Q}\s{0,8}(?:[:=]|=>)\s{0,8}${Q}`;

/** Headers whose whole value is the secret. */
const SIGN_IN = new RegExp(
	String.raw`\b((?:proxy-)?authorization|x-api-key)(${SIGN})((?:basic|bearer|token|digest)\s+)?[^\s"'\\,;]{3,}`,
	"gi",
);
const COOKIE = new RegExp(String.raw`\b((?:set-)?cookie)(${SIGN})[^\n"'\\]{3,}`, "gi");

/** A name and password in an address, `postgres://name:password@host`. */
const IN_ADDRESS = /(:\/\/[^\s/:@]{0,200}:)[^\s/@]{1,200}(?=@)/g;

/** A name and password for a command: `curl -u name:password`, `mysql -ppassword`. */
const FOR_CURL = /(\s(?:-u|--user|--proxy-user)[ =]?["']?[^\s:"']{1,100}:)[^\s"']{1,200}/g;
const FOR_MYSQL =
	/(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|sshpass)\b[^\n|;&]{0,300}?\s-p["']?)[^\s"']{3,200}/g;
/** A Telegram bot's token, and an address that is a secret by itself. */
const BOT = /\b\d{8,10}:[\w-]{30,}/g;
const HOOK = /(\bhooks\.slack\.com\/(?:services|workflows)\/|\bdiscord(?:app)?\.com\/api\/webhooks\/)[^\s"'\\]+/g;

/** The words that announce a secret: a password, which may be any word, and a key, which looks like none. */
/** What may stand before them: `db_`, `x-api-`, or grown together as in `apiKey`. */
const PART = "(?:[A-Za-z0-9]{1,40}[_-]){0,6}[A-Za-z0-9]{0,20}?";
const PASSWORD = `${PART}(?:pass(?:word|code|phrase|wd)?s?|pwd|wachtwoord(?:en)?|pin(?:[ -]?code)?)`;
const KEY = `${PART}(?:tokens?|secrets?|keys?|bearer|credentials?)`;
/** A few words up to `is`. */
const IS = String.raw`(?:\s+(?!is\b|was\b)[^\s.!?]{1,40}){0,6}?\s+(?:is|was|to)\s+(?:now\s+|set\s+to\s+)?["'\`]?`;
const VALUE = String.raw`([^\s"'\`,;)\]}\\]{3,})`;

const SIGNED = new RegExp(`\\b(${PASSWORD}|${KEY})(${SIGN})${VALUE}`, "gi");
const SAID = new RegExp(`\\b(${PASSWORD}|${KEY})(${IS})${VALUE}`, "gi");
const BESIDE = new RegExp(`\\b(${PASSWORD}|${KEY})(\\s+["'\`]?)${VALUE}`, "gi");

/** A password that is an ordinary word is one only when it isn't a word a sentence goes on with. */
const GOES_ON =
	/^(?:a|an|the|that|this|these|those|not|no|too|to|in|on|at|for|from|by|with|of|as|so|if|when|where|what|which|who|how|why|and|or|but|it|its|his|her|my|your|our|their|there|here|now|still|also|only|always|never|just|wrong|right|correct|incorrect|missing|needed|required|optional|stored|saved|kept|set|shown|hidden|encrypted|expired|invalid|valid|being|been|one|weak|strong|short|long|empty|the same|het|een|de|niet|in de|fout|goed|nodig|field|screen|page|reset|manager|store|launch|null|none|undefined|true|false|string|number)[.!?]?$/i;
const PLAIN = /^[\p{L}]+[.!?:]?$/u;
/** A count, `1,204` or `12k`: "tokens: 1204" holds no secret. */
const COUNT = /^[\d.,_]+[kKmMbB%]?$/;

const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const MAIL = /[\w.+-]{1,100}@[\w-]{1,100}\.[\w.]{2,60}/g;
const PHONE = /\+\d[\d ()-]{7,20}\d/g;
/** A number as it is written inside a country, `081-234-5678`. */
const LOCAL_PHONE = /(?<![\d.:/-])0\d{1,3}[ -]\d{3}[ -]?\d{3,4}(?![\d-])/g;
/** The same without spaces. */
const PLAIN_PHONE = /(?<![\w.:/=#-])0\d{8,9}(?![\w-])/g;
const LONG = /[A-Za-z0-9_+=-]{20,}/g;

const IS_PASSWORD = new RegExp(`^${PASSWORD}$`, "i");
const IS_SECRET = new RegExp(`^(?:${PASSWORD}|${KEY}|authorization|cookie|x-api-key)$`, "i");

/** The longest text that is looked through. */
export const TEXT_MAX = 20_000;

/** `text` cut in its middle to about `max` characters, at spaces, so no key is cut into halves that look like nothing. */
export function cut(text: string, max: number = TEXT_MAX): string {
	if (text.length <= max) return text;
	const half = Math.floor(max / 2);
	const back = text.slice(0, half).search(/\s\S{0,400}$/);
	const ahead = text.slice(text.length - half).search(/\s/);
	const head = text.slice(0, back === -1 ? half : back);
	const tail = text.slice(text.length - half + (ahead === -1 || ahead > 400 ? 0 : ahead + 1));
	return `${head}\n[… ${text.length - head.length - tail.length} characters left out …]\n${tail}`;
}

/** `text` without what looks like a secret, an email address or a phone number; cut first (`cut`). */
export function masked(text: string, strength: Strength = "stored", max: number = TEXT_MAX): string {
	const harmless = (word: string, value: string): boolean =>
		value.startsWith(MASK) ||
		COUNT.test(value) ||
		GOES_ON.test(value) ||
		(PLAIN.test(value) && !IS_PASSWORD.test(word));
	// Before the cut, which could leave a key without its first line.
	const out = cut(text.includes("PRIVATE KEY-----") ? text.replace(PRIVATE_KEY, MASK) : text, max)
		.replace(KNOWN, MASK)
		.replace(
			SIGN_IN,
			(_whole, word: string, between: string, how: string | undefined) => `${word}${between}${how ?? ""}${MASK}`,
		)
		.replace(COOKIE, `$1$2${MASK}`)
		.replace(IN_ADDRESS, `$1${MASK}`)
		.replace(FOR_CURL, `$1${MASK}`)
		.replace(FOR_MYSQL, `$1${MASK}`)
		.replace(BOT, MASK)
		.replace(HOOK, `$1${MASK}`)
		.replace(SIGNED, (whole, word: string, between: string, value: string) =>
			harmless(word, value) ? whole : `${word}${between}${MASK}`,
		)
		.replace(SAID, (whole, word: string, between: string, value: string) =>
			harmless(word, value) ? whole : `${word}${between}${MASK}`,
		)
		.replace(BESIDE, (whole, word: string, between: string, value: string) =>
			PLAIN.test(value) || !/\d/.test(value) || /^[\d.,:-]+$/.test(value) || COUNT.test(value)
				? whole
				: `${word}${between}${MASK}`,
		)
		.replace(MAIL, "[address]")
		.replace(PHONE, "[number]")
		.replace(LOCAL_PHONE, "[number]")
		.replace(PLAIN_PHONE, "[number]");
	if (strength === "stored") return out;
	return out.replace(UUID, MASK).replace(LONG, (long) => (random(long) ? MASK : long));
}

/** Every text in `value`, masked; a text under a name such as `password` goes whole. */
export function maskedDeep(value: unknown, strength: Strength = "stored", max: number = TEXT_MAX): unknown {
	if (typeof value === "string") return masked(value, strength, max);
	if (Array.isArray(value)) return value.map((each) => maskedDeep(each, strength, max));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([name, each]) => [
				name,
				typeof each === "string" && IS_SECRET.test(name) && !COUNT.test(each) && each !== ""
					? MASK
					: maskedDeep(each, strength, max),
			]),
		);
	return value;
}

/** Whether a long text looks made by a machine: letters and digits that change too often to be words or dates. */
function random(text: string): boolean {
	if (!/\d/.test(text) || !/[A-Za-z]/.test(text)) return false;
	const runs = text.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? [];
	return runs.reduce((sum, { length }) => sum + length, 0) / runs.length < 3.2;
}
