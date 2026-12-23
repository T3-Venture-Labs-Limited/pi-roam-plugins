// The limits of event-driven runs (ohmydsh's engine.spec.ts "rate limits", as pure decisions).
import assert from "node:assert/strict";
import { it } from "node:test";
import { RejectLimiter, rateDecision } from "../engine/limits.ts";

const limits = { perHour: 2, gapSeconds: 10 };

it("holds back for the gap, its own hour, then everyone's", () => {
	assert.equal(rateDecision({ lastAt: 0, own: 0, all: 0 }, limits, 1_000_000), undefined);
	assert.equal(rateDecision({ lastAt: 995_000, own: 1, all: 1 }, limits, 1_000_000), "min-interval");
	assert.equal(rateDecision({ lastAt: 0, own: 2, all: 2 }, limits, 1_000_000), "rate-limited");
	assert.equal(rateDecision({ lastAt: 0, own: 0, all: 60 }, limits, 1_000_000), "global-rate-limited");
});

it("logs at most ten refused calls a minute", () => {
	const limiter = new RejectLimiter(10);
	for (let call = 0; call < 10; call++) assert.equal(limiter.allow(1_000 + call), true);
	assert.equal(limiter.allow(2_000), false);
	assert.equal(limiter.allow(62_000), true);
});
