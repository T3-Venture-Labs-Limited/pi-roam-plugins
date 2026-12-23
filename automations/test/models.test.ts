// The model of a run whose automation names none: what a new session there starts with in the coding app, never none.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { startingModel } from "../models.ts";
import { answers, asServer, automation, conversation, holding, untilRuns, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world(["Done."]);
});
afterEach(() => w.close());

it("runs on the first model offered where no session defaults name one", async () => {
	const id = await automation(w, { target: { model: null } });
	await holding(w, id, (ref, ctx) => ref.runNow!({}, ctx));
	const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
	await conversation(w, run!.session, async (_view, waitFor) => waitFor((now) => answers(now)[0] === "Done."));
	assert.deepEqual(await asServer(w, (ctx) => startingModel(w.home, ctx)), { ...w.model, thinking: "medium" });
});

it("fails, saying so, where nothing is offered, and makes no session", async () => {
	const pi = await asServer(w, async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const id = await automation(w, { target: { model: null } }, { workspace: pi });
	await holding(w, id, (ref, ctx) => ref.runNow!({}, ctx), { workspace: pi });
	const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "failed");
	assert.match(run!.error, /no model is offered there/);
	assert.equal(run!.session, "");
});
