// The clock's rules, over a day's end, a week, a change of the hour and a change of the time zone.

import assert from "node:assert/strict";
import { it } from "node:test";
import { checkDue, nextCheck, snoozeEnd } from "../when.ts";

const zone = "Europe/Paris";
const at = (time: string) => Date.parse(time);
const TIMES = ["11:00", "13:00", "19:00"];

it("snoozes for three hours, until tomorrow 12:00 and until Monday 12:00", () => {
	const tuesday = at("2026-12-22T15:00:00+01:00");
	assert.equal(snoozeEnd("3-hours", tuesday, zone), at("2026-12-22T18:00:00+01:00"));
	assert.equal(snoozeEnd("tomorrow", tuesday, zone), at("2026-12-23T12:00:00+01:00"));
	assert.equal(snoozeEnd("monday", tuesday, zone), at("2026-12-28T12:00:00+01:00"));
	assert.equal(snoozeEnd("monday", at("2026-12-28T09:00:00+01:00"), zone), at("2027-01-04T12:00:00+01:00"));
	// Summer time starts in the night of 28 March 2027.
	assert.equal(snoozeEnd("tomorrow", at("2027-03-27T15:00:00+01:00"), zone), at("2027-03-28T12:00:00+02:00"));
});

it("is due once for the newest time passed today", () => {
	const last = at("2026-12-22T11:00:10+01:00");
	assert.equal(checkDue(TIMES, 0, at("2026-12-22T10:59:00+01:00"), zone), false);
	assert.equal(checkDue(TIMES, 0, at("2026-12-22T11:00:00+01:00"), zone), true);
	assert.equal(checkDue(TIMES, last, at("2026-12-22T12:59:00+01:00"), zone), false);
	assert.equal(checkDue(TIMES, last, at("2026-12-22T21:00:00+01:00"), zone), true);
	assert.equal(checkDue(TIMES, last, at("2026-12-23T08:00:00+01:00"), zone), false);
	assert.equal(checkDue([], 0, last, zone), false);
});

it("knows the next time, today or tomorrow", () => {
	assert.equal(nextCheck(TIMES, at("2026-12-22T14:00:00+01:00"), zone), at("2026-12-22T19:00:00+01:00"));
	assert.equal(nextCheck(TIMES, at("2026-12-22T20:00:00+01:00"), zone), at("2026-12-23T11:00:00+01:00"));
	assert.equal(nextCheck(TIMES, at("2026-12-22T20:00:00+01:00"), "Asia/Jakarta"), at("2026-12-23T11:00:00+07:00"));
	assert.equal(nextCheck([], 0, zone), undefined);
});
