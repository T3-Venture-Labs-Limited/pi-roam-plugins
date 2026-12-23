// A throwaway Pi to look at: a real server with a fake model, stand-ins for Langfuse and Jev, and eight weeks of made-up
// runs. Prints where it is and a token for the browser's storage, and stops with its process:
//   node --import @earendil-works/pi-roam/v1/testing/register test/demo.ts [new] [folder of another plugin…]
// `new`: as on the first day, with answers to mark and no number yet.

import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type SessionId,
	SIGN_IN_STORAGE,
} from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { owner as machineOwner, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import type { RunNumbers } from "../own.ts";
import { RunsStore } from "../store.ts";
import { fakes } from "./fakes.ts";

const DAY = 86_400_000;
const fresh = process.argv.includes("new");
const others = process.argv.slice(2).filter((each) => each.startsWith("/"));
const f = await fakes();
const t = await testServer(
	{ plugins: [fileURLToPath(new URL("../", import.meta.url)), ...others, TEST_MODEL_PROVIDER] },
	context,
);
const owner = await machineOwner(t, context);
const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);

/** The same made-up numbers every time. */
let seed = 7;
const chance = () => {
	seed = (seed * 16_807) % 2_147_483_647;
	return seed / 2_147_483_647;
};
const pick = <T>(all: readonly T[]): T => all[Math.floor(chance() * all.length)]!;
const CHATS = [
	["Newsletter for the spring sale", "Shop"],
	["Broken stock count after the import", "Shop"],
	["Compare three label printers", ""],
	["Menu page loads slowly on phones", "Bakery site"],
	["Invoices for November", "Books"],
	["Opening hours on the map", "Bakery site"],
	["Which oven to buy", ""],
	["Move the product photos", "Shop"],
] as const;
const MODELS = [
	["claude-opus-5-6", 2_400, 66, 4],
	["claude-sonnet-5-6", 1_500, 92, 1],
	["gpt-5.7", 1_900, 81, 1.6],
] as const;
const REPLIES = [
	[
		"Make the newsletter for the spring sale and put the test version in my mailbox.",
		"The newsletter is ready and the test version is in your mailbox.\n\n- **Six sale products**, with the new photos\n- The button goes to the spring page\n- Subject: *Spring is in the oven*\n\nStatus: done, nothing needed from you.",
		"I can't see it in my mailbox",
	],
	[
		"Why is the stock count wrong?",
		"The import counts returned items twice. I changed `import.ts` so that a return is taken off once, and ran it again: 212 items, the same as the shelf list.",
		"Great, now do the same for the cups",
	],
	[
		"Which label printer should I buy?",
		"Take the second one. Its duty cycle covers your peak throughput, and the consumables amortise under the subscription tier.",
		"what do you mean?",
	],
	[
		"Make the menu page faster on phones",
		"The photos were far too large. They are now loaded in the size the phone needs: the page went from 6.1 s to 1.8 s on a slow phone.",
		"you may put it live",
	],
] as const;

await asServer(async (ctx) => {
	const store = await ctx.get(RunsStore, {});
	const now = Date.now();
	let n = 0;
	for (let back = fresh ? 2 : 55; back >= 0; back--) {
		const weekend = [0, 6].includes(new Date(now - back * DAY).getDay());
		const count = Math.round((weekend ? 5 : 16) * (0.6 + 0.8 * chance()));
		for (let i = 0; i < count; i++) {
			const at = Math.min(now - 60_000 * (count - i), now - back * DAY - 6 * 3_600_000 * chance());
			const [chat, project] = pick(CHATS);
			const [model, first, speed, price] = pick(MODELS);
			const replies = 3 + Math.floor(chance() * 30);
			const output = replies * (150 + Math.floor(chance() * 500));
			const cost = replies * 0.035 * price * (0.5 + chance());
			const luck = chance();
			const trace = (++n).toString(16).padStart(32, "0");
			const judged = !fresh || back > 0;
			const wrong = chance() < 0.17 + back * 0.002;
			const run: RunNumbers = {
				trace,
				conversation: "1",
				first: n * 10,
				last: n * 10 + 8,
				by: chance() < 0.8 ? "person" : "helper",
				who: "sam",
				parent: "",
				startedAt: Math.round(at) as EpochMs,
				endedAt: Math.round(at + replies * 9_000) as EpochMs,
				ending: luck < 0.02 ? "failed" : "answered",
				answerAt: Math.round(at + replies * 8_000) as EpochMs,
				answerKey: trace.slice(-8),
				models: [
					{
						model,
						replies,
						cost,
						input: replies * 900,
						cached: replies * 61_000,
						kept: replies * 2_100,
						output,
						timedTokens: output,
						timedMs: (output / (speed * (0.8 + 0.4 * chance()))) * 1_000,
						firstMs: [first * (0.6 + chance())],
					},
				],
				cost,
				upkeep: 0,
				waitMs: first * (0.7 + 1.2 * chance() ** 3 * 3),
				calls: replies * 2,
				errors: [],
				stuck: luck > 0.975 ? "bash" : "",
				unchecked: luck > 0.94 && luck < 0.96,
				saysDone: chance() < 0.45,
				during: 0,
				imported: false,
			};
			await store.add(
				{
					session: "01900000-0000-7000-8000-000000000002" as SessionId,
					chat,
					project,
					run,
					bookmark: { through: run.last, from: run.first, counted: 0, before: 0 },
					replyTo: null,
				},
				ctx,
			);
			if (!judged || run.by !== "person" || chance() < 0.25) continue;
			const [request, answer, next] = wrong ? pick([REPLIES[0], REPLIES[2]]) : pick([REPLIES[1], REPLIES[3]]);
			// His message comes with the run after it.
			await store.add(
				{
					session: "01900000-0000-7000-8000-000000000002" as SessionId,
					chat,
					project,
					run: {
						...run,
						trace: (++n + 0xf0000).toString(16).padStart(32, "0"),
						by: "unknown",
						cost: 0,
						models: [],
						calls: 0,
						ending: "answered",
						stuck: "",
						unchecked: false,
						answerAt: 0 as EpochMs,
						waitMs: null,
					},
					bookmark: { through: run.last, from: run.first, counted: 0, before: 0 },
					replyTo: { trace, text: { request, answer, next }, at: (run.endedAt + 60_000) as EpochMs },
				},
				ctx,
			);
			const unclear = next.startsWith("what");
			await store.judge(
				{
					trace,
					corrected: wrong && !unclear ? 0.7 + 0.25 * chance() : 0.3 * chance(),
					unclear: wrong && unclear ? 0.7 + 0.25 * chance() : 0.2 * chance(),
					kind: wrong ? "wrong" : "",
					cost: 0.00005,
					week: (now - (now % (7 * DAY))) as EpochMs,
				},
				ctx,
			);
			if (!fresh && back > 7 && chance() < 0.25)
				await store.mark({ trace, wrong: wrong ? chance() < 0.85 : chance() < 0.04 }, ctx);
		}
	}
});

const issued = await asServer(async (ctx) =>
	(await ctx.get(SignIns, {})).issue(
		{
			person: owner.person,
			name: owner.name,
			provider: "test",
			subject: owner.person,
			label: "demo",
			kind: "browser",
		},
		ctx,
	),
);
console.log(JSON.stringify({ url: `http://127.0.0.1:${t.port}`, key: SIGN_IN_STORAGE, token: issued.token }));
const stop = () => void Promise.allSettled([t.close(context), f.close()]).finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
setInterval(() => {}, DAY);
