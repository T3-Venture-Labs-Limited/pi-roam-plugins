import assert from "node:assert/strict";
import { it } from "node:test";
import { FollowOmarchy } from "../contract.ts";
import { followsHere } from "../follow.ts";

const desktop = "Mozilla/5.0 (X11; Linux x86_64)";
const proxy = "roam.example.org";

it("keeps the default and all saved choices from version 1", () => {
	assert.equal(FollowOmarchy.default, "here");
	for (const value of ["here", "everywhere", "off"]) assert.equal(FollowOmarchy.migrate?.(value, 1), value);
	for (const host of ["localhost", "127.0.0.1", "127.0.1.1", "[::1]"]) assert.ok(followsHere("here", host, desktop));
	assert.equal(followsHere("here", proxy, desktop), false);
	assert.equal(followsHere("everywhere", proxy, "iPhone"), true);
	assert.equal(followsHere("off", "localhost", desktop), false);
});

it("lets Linux desktops follow through a proxy without also opting in phones and tablets", () => {
	for (const host of [proxy, "localhost"]) {
		assert.ok(followsHere("linux", host, desktop));
		for (const ua of [
			"Linux; Android 15; Mobile",
			"iPhone",
			"Macintosh",
			"Windows NT",
			"Linux; Android 16",
			"Linux Tablet",
			"",
		]) {
			assert.equal(followsHere("linux", host, ua), false, ua);
		}
	}
});
