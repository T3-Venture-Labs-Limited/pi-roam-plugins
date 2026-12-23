// A run that may only read, in a real session with its real tools: bash and what a script calls are refused, reading
// goes on, and a person's message in the same session lifts it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, it } from "node:test";
import { uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { readsOnly } from "../read-tools.ts";
import { answers, as, automation, conversation, holding, untilRuns, type World, world } from "./world.ts";

let w: World;
after(() => w?.close());

/** The texts of the tools' results in a view, in order. */
function results(view: ConversationView | null): string[] {
	return (view?.entries ?? []).flatMap((entry) =>
		(entry.model ?? []).flatMap((message) =>
			message.role === "toolResult"
				? [message.content.map((part) => (part.type === "text" ? part.text : "")).join("")]
				: [],
		),
	);
}

it("refuses commands and changes, lets it read, and ends with the next person's message", async () => {
	const touch = (name: string) => callAnswer("bash", { command: `touch ${name}` });
	w = await world([
		touch("by-event"),
		callAnswer("codemode", { code: 'return await tools.bash({ command: "touch by-script" });' }),
		callAnswer("read", { path: "note.txt" }),
		"I only read.",
		touch("by-person"),
		"Now I may.",
	]);
	const file = (name: string) => join(w.folder, name);
	await writeFile(file("note.txt"), "a note");
	const id = await automation(w, { target: { tools: "read" } });
	await holding(w, id, (ref, ctx) => ref.runNow!({}, ctx));
	const [run] = await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
	const { session } = run!;
	await conversation(w, session, async (view, waitFor) => {
		await waitFor((now) => answers(now).includes("I only read."));
		const [bash, script, read] = results(view());
		assert.match(bash!, /may only read/);
		assert.match(script!, /may only read/);
		assert.match(read!, /a note/);
		assert.ok(!existsSync(file("by-script")) && !existsSync(file("by-event")));
		await as(w, w.owner, async (ctx) => {
			const send = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "send")!;
			await send.submit({ parts: ["Go on."], whenBusy: "followUp", requestId: uuidv7() }, ctx);
		});
		await waitFor((now) => answers(now).includes("Now I may."));
		assert.ok(existsSync(file("by-person")));
	});
});

it("knows the weekly run's five tools by name, and nothing else of that plugin", () => {
	for (const tool of ["week", "choose", "run", "finding", "report"])
		assert.ok(readsOnly(`superdao__langfuse__reader__${tool}`), tool);
	assert.ok(!readsOnly("superdao__langfuse__reader__delete"));
	assert.ok(!readsOnly("bash"));
});
