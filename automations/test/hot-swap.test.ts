// Pi Roam's hot-swap probe over this plugin: applies while its server, workers and page are used retain nothing of the
// old code. Needs a Chromium (`CHROMIUM_BIN`).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, hotSwapProbe } from "@earendil-works/pi-roam/v1/testing";
import { ROOT } from "./world.ts";

it("leaves nothing of old code after applies", { timeout: 300_000, skip: BROWSER_SKIP }, async () => {
	const report = await hotSwapProbe({ lane: "alone", plugins: [ROOT], kinds: ["server", "worker", "web"] }, context);
	assert.deepEqual([report.retained, report.applyFailures], [[], []], report.text);
	assert.equal(report.marked.length, 3, report.marked.join(", "));
});
