import assert from "node:assert/strict";
import { test } from "node:test";
import { cut, masked, maskedDeep, TEXT_MAX } from "../masking.ts";

const gone = (text: string, secret: string) => assert.ok(!masked(text).includes(secret), masked(text));
const stays = (text: string) => assert.equal(masked(text), text);

test("keys, passwords and headers go", () => {
	gone("the key is sk-proj-abcdefghijklmnop1234", "abcdefghijklmnop");
	gone("-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk\nAAAA\n-----END OPENSSH PRIVATE KEY-----", "b3BlbnNza");
	gone("-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBg cut off here", "MIIEvQIB");
	gone("Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz");
	gone('curl -H "authorization: Bearer abc.def.ghi"', "abc.def.ghi");
	gone("Cookie: session=abcd1234; other=xyz", "abcd1234");
	gone("cookie: session=abcd1234; other=xyz", "xyz");
	gone("postgres://shop:hunter22@localhost/shop", "hunter22");
	gone("DB_PASSWORD=hunter22", "hunter22");
	gone('{ dbPassword: "hunter22", apiKey: "zz-11-yy-22" }', "hunter22");
	gone('{ dbPassword: "hunter22", apiKey: "zz-11-yy-22" }', "zz-11-yy-22");
	gone("the password for the shop is Hunter22", "Hunter22");
	gone(JSON.stringify(JSON.stringify({ password: "hunter22" })), "hunter22");
	gone(JSON.stringify(JSON.stringify(JSON.stringify({ api_key: "zz-11-yy-22" }))), "zz-11-yy-22");
});

test("a command's passwords, bots' tokens and secret addresses go", () => {
	// Put together here, so a scan for secrets doesn't take the made-up one for real.
	const made = ["Sup3r", "Secret99"].join("");
	gone(`curl -u admin:${made} https://x.y`, made);
	gone(`mysql -h db -p${made} shop`, made);
	gone("bot 7712345678:AAHk3jf9_dkfj3kdkfj3kdkfjJDKFJ3kdk", "AAHk3jf9");
	gone("https://hooks.slack.com/services/T000/B000/XXXXabcd1234", "XXXXabcd1234");
	stays("mkdir -p src/pages && ssh -p 2222 host");
	const key = `-----BEGIN PRIVATE KEY-----\n${"MIIEvQIBADANBgkq\n".repeat(80)}-----END PRIVATE KEY-----`;
	gone(`${"word ".repeat(1_900)}${key}${" word".repeat(4_000)}`, "MIIEvQIB");
});

test("addresses and phone numbers go", () => {
	gone("write to jane@example.com", "jane@example.com");
	gone("call +1 202 555 0143", "0143");
	gone("call 081-234-5678", "234-5678");
	gone("call 0812345678 now", "0812345678");
});

test("what a claim is checked with stays", () => {
	stays("commit 5c08c9e2f1aa3b7c9d0e1f2a3b4c5d6e7f8a9b0c done");
	stays("session 01900000-0000-7000-8000-000000000002");
	stays("tokens: 1204, max_tokens=8192, 2026-12-22 14:10:03");
	stays("256 passed, 8 deselected in 5.52s");
	stays("the monkey: banana, keyboard = qwerty, keys: 14");
	stays("the key is missing and the password field is empty");
});

test("for Jev long random texts go too", () => {
	const hash = "5c08c9e2f1aa3b7c9d0e1f2a3b4c5d6e7f8a9b0c";
	assert.ok(!masked(`commit ${hash}`, "sent").includes(hash));
});

test("a value under a secret's name goes, whatever it looks like", () => {
	assert.deepEqual(
		maskedDeep({ password: "tea", nested: [{ apiKey: "tea", "api-key": "tea" }], tokens: "12", name: "tea" }),
		{
			password: "[removed]",
			nested: [{ apiKey: "[removed]", "api-key": "[removed]" }],
			tokens: "12",
			name: "tea",
		},
	);
});

test("a long text is cut in its middle, at spaces", () => {
	const text = `${"word ".repeat(10_000)}end`;
	const out = cut(text);
	assert.ok(out.length < TEXT_MAX + 100);
	assert.match(out, /^word word/);
	assert.match(out, /characters left out/);
	assert.match(out, /word end$/);
});

test("texts made to be slow take under a second together, whatever their size", () => {
	const slow = [
		"abcDEF123-_".repeat(500_000),
		`password ${"word_a-".repeat(700_000)}`,
		"key ".repeat(1_250_000),
		`password ${"a ".repeat(2_500_000)}`,
		"a_".repeat(2_500_000),
		"0".repeat(5_000_000),
		'\\"'.repeat(2_500_000),
		"-----BEGIN PRIVATE KEY-----".repeat(200_000),
		`://${"a:".repeat(2_500_000)}`,
		`${"a.".repeat(2_500_000)}@`,
	];
	for (const text of slow) {
		const from = performance.now();
		masked(text);
		masked(text, "sent");
		const took = performance.now() - from;
		assert.ok(took < 1000, `${text.slice(0, 20)}: ${took.toFixed(0)} ms`);
	}
});
