// The line the log shows of an answer: its first words, plain.
import assert from "node:assert/strict";
import { it } from "node:test";
import { firstLine } from "../line.ts";

it("takes the first line with words, without Markdown's signs", () => {
	for (const [answer, line] of [
		["Done.", "Done."],
		["\n\n## Three things matter today\n\nFirst…", "Three things matter today"],
		["- **2 need you**, `main` can wait\n- more", "2 need you, main can wait"],
		["1. [x] Filed the *invoice*", "Filed the invoice"],
		["> > quoted", "quoted"],
		["See [the page](https://example.com/a_(b)) now", "See the page now"],
		["![a chart](x.png)", "a chart"],
		["<https://example.com>", "https://example.com"],
		["| Name | State |\n| --- | --- |", "Name · State"],
		["---\n***\nAfter the rule", "After the rule"],
		["```sh\nnpm test\n```\nAll 12 pass", "All 12 pass"],
		["```sh\nnpm test\n```", "npm test"],
		["<!-- note\nmore --><b>Bold</b> <script>x</script>", "Bold x"],
		["snake_case_name and 2*3*4 stay", "snake_case_name and 2*3*4 stay"],
		["\\*not a star\\*", "*not a star*"],
		["", ""],
		["\n---\n", ""],
		["عنوان", "عنوان"],
	] as const)
		assert.equal(firstLine(answer), line, answer);
});

it("is at most 200 characters, never half of one, also of a long answer", () => {
	const line = firstLine(`${"a".repeat(198)}😀${"b".repeat(10_000)}`);
	assert.ok(line.length <= 200 && line.endsWith("a…"), line);
	const started = performance.now();
	firstLine("[".repeat(10_000) + "*_`".repeat(5_000) + "<".repeat(10_000));
	assert.ok(performance.now() - started < 200);
});
