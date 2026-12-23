// The editor's form and the settings it says (after ohmydsh's tests/client/model.spec.ts, MIT, Superdao): every template
// survives the round trip, a rule left alone keeps its start, and what is wrong is said by field.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { FIRST_LIMITS, type Source, WEBHOOK_AUTHS } from "../contract.ts";
import { curlExample } from "../curl.ts";
import { type Draft, draftFollows, draftOf, settingsOf, withFollows } from "../draft.ts";
import { generateSecret, verifyWebhook } from "../engine/auth.ts";
import { fromTemplate, TEMPLATES } from "../templates.ts";

const NOW = Date.parse("2026-12-22T01:00:00Z");
const ZONE = "Asia/Jakarta";
const said = (draft: Draft, stored?: Source) =>
	settingsOf(draft, { description: "", now: NOW, ...(stored === undefined ? {} : { stored }) });

describe("templates", () => {
	for (const template of TEMPLATES) {
		it(`${template} goes through the form unchanged`, () => {
			const settings = fromTemplate(template, NOW);
			const back = settingsOf(draftOf(settings, ZONE, NOW), { description: settings.description, now: NOW });
			if (template === "blank") return assert.deepEqual(back, { kind: "wrong", errors: { prompt: "required" } });
			assert.deepEqual(back, { kind: "ready", settings });
		});
	}
	it("lets a run started from outside only read, and never offers one that may do more", () => {
		for (const template of ["webhook", "github", "folder", "meeting"] as const)
			assert.equal(fromTemplate(template, NOW).target.tools, "read", template);
	});
});

describe("the form", () => {
	const stored: Source = {
		kind: "schedule",
		times: {
			kind: "repeat",
			rule: "DTSTART;TZID=Asia/Jakarta:20261202T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=30",
		},
	};
	const base = { ...fromTemplate("briefing", NOW), source: stored };

	it("shows an imported rule in simple terms and keeps it as it was while it says the same", () => {
		const draft = draftOf(base, ZONE, NOW);
		assert.deepEqual([draft.repeat, draft.time, draft.timeZone], ["weekday", "09:30", ZONE]);
		const same = said({ ...draft, prompt: "Another." }, stored);
		assert.deepEqual(same.kind === "ready" && same.settings.source, stored);
		const later = said({ ...draft, time: "10:00" }, stored);
		assert.deepEqual(later.kind === "ready" && later.settings.source, {
			kind: "schedule",
			times: {
				kind: "repeat",
				rule: "DTSTART;TZID=Asia/Jakarta:20261221T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
			},
		});
	});

	it("starts on this computer's zone, takes a fixed one, and goes back", () => {
		const draft = draftOf(fromTemplate("briefing", NOW), "Europe/Paris", NOW);
		assert.deepEqual([draft.follows, draft.timeZone, draftFollows(draft)], [true, "Europe/Paris", true]);
		const rule = (change: Partial<Draft>) => {
			const answer = said({ ...draft, ...change });
			assert.ok(answer.kind === "ready" && answer.settings.source.kind === "schedule");
			return answer.settings.source.times;
		};
		assert.deepEqual(rule({}), { kind: "repeat", rule: "DTSTART:20261220T090000\nRRULE:FREQ=DAILY" });
		// An empty zone is no matter while none is asked for.
		assert.deepEqual(rule({ timeZone: "" }), rule({}));
		assert.deepEqual(rule(withFollows(draft, false)), {
			kind: "repeat",
			rule: "DTSTART;TZID=Europe/Paris:20261221T090000\nRRULE:FREQ=DAILY",
		});
		assert.deepEqual(rule({ repeat: "once", date: "2026-12-24" }), {
			kind: "once",
			at: "2026-12-24T09:00",
			timeZone: "computer",
		});
		const fixed = said({ ...draft, follows: false, timeZone: "" });
		assert.deepEqual(fixed.kind === "wrong" && fixed.errors, { timeZone: "required" });
	});

	it("changes a stored fixed schedule to follow this computer, keeping its time of day", () => {
		const draft = draftOf(base, "Europe/Paris", NOW);
		assert.deepEqual([draft.follows, draft.timeZone], [false, ZONE]);
		const answer = said({ ...draft, ...withFollows(draft, true) }, stored);
		assert.deepEqual(answer.kind === "ready" && answer.settings.source, {
			kind: "schedule",
			times: { kind: "repeat", rule: "DTSTART:20261220T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
		});
	});

	it("reads from a custom rule whether it follows, and rewrites it when that is picked", () => {
		const draft: Draft = {
			...draftOf(base, ZONE, NOW),
			repeat: "rule",
			rule: "DTSTART;TZID=Asia/Jakarta:20261224T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;UNTIL=20270301T020000Z",
		};
		assert.equal(draftFollows(draft), false);
		const following = { ...draft, ...withFollows(draft, true) };
		assert.equal(
			following.rule,
			"DTSTART:20261224T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;UNTIL=20270301T090000",
		);
		assert.equal(draftFollows(following), true);
		assert.equal({ ...following, ...withFollows(following, false) }.rule, draft.rule);
	});

	it("says what is wrong by field", () => {
		const draft = draftOf(base, ZONE, NOW);
		const errors = (change: Partial<Draft>) => {
			const answer = said({ ...draft, ...change });
			return answer.kind === "wrong" ? answer.errors : {};
		};
		assert.deepEqual(errors({ prompt: " " }), { prompt: "required" });
		assert.deepEqual(errors({ time: "" }), { time: "required" });
		assert.deepEqual(errors({ repeat: "week", days: [] }), { days: "required" });
		assert.deepEqual(errors({ repeat: "minutes", count: "0" }), { count: "number" });
		assert.deepEqual(errors({ repeat: "once", date: "" }), { date: "required" });
		assert.deepEqual(errors({ kind: "file", folder: "", pattern: "*.pdf" }), { folder: "required" });
		assert.deepEqual(errors({ kind: "file", folder: "~/a", pattern: "*", siblingFile: "m.json" }), {
			siblingField: "required",
			siblingEquals: "required",
		});
		assert.deepEqual(errors({ perHour: "0", gap: "x" }), { perHour: "number", gap: "number" });
	});

	it("reads webhook events and a file's condition", () => {
		const draft = { ...draftOf(base, ZONE, NOW), events: " push, ,pull_request ", settle: "3" };
		const hook = said({ ...draft, kind: "webhook", auth: "standard-webhooks" });
		assert.deepEqual(hook.kind === "ready" && hook.settings.source, {
			kind: "webhook",
			auth: "standard-webhooks",
			events: ["push", "pull_request"],
		});
		const file = said({
			...draft,
			kind: "file",
			folder: " ~/drop ",
			pattern: "*.pdf",
			siblingFile: "metadata.json",
			siblingField: "status",
			siblingEquals: "completed",
		});
		assert.deepEqual(file.kind === "ready" && file.settings.source, {
			kind: "file",
			folder: "~/drop",
			pattern: "*.pdf",
			settleSeconds: 3,
			sibling: { file: "metadata.json", field: "status", equals: "completed" },
		});
		assert.deepEqual(file.kind === "ready" && file.settings.limits, FIRST_LIMITS);
	});
});

for (const auth of WEBHOOK_AUTHS) {
	it(`shows a call that works for ${auth}, its secret only from $SECRET`, async () => {
		const calls: { headers: IncomingHttpHeaders; body: Buffer; remoteAddress: string | undefined }[] = [];
		const server = createServer(async (request, response) => {
			const body = Buffer.concat(await request.toArray());
			calls.push({ headers: request.headers, body, remoteAddress: request.socket.remoteAddress });
			response.end();
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		try {
			const secret = generateSecret();
			const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
			const example = curlExample(url, auth, ["push"]);
			assert.ok(!example.includes(secret));
			await promisify(execFile)("bash", ["-c", example], { env: { ...process.env, SECRET: secret } });
			const [call] = calls;
			assert.deepEqual(verifyWebhook({ auth, secret, now: Date.now(), ...call! }), { ok: true });
			assert.equal(call!.headers[auth === "hmac-sha256" ? "x-github-event" : "x-event-type"], "push");
			assert.equal(JSON.parse(call!.body.toString()).type, "test");
		} finally {
			server.close();
		}
	});
}
