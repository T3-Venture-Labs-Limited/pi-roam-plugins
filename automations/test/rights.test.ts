// Who may do what: a rung each, runs that never do more than whoever set the automation last may, and an automation
// switched off after three failures.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type PiRoamPrincipal,
	type Role,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, person, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { AutomationKind, type ListedAutomation, MyAutomations, SwitchesKind } from "../contract.ts";
import { AutomationsStore } from "../store.ts";
import { until as soon } from "./helpers.ts";
import { notified } from "./notifier.ts";
import { as, asServer, automation, holding, settings, untilRuns, type World, world } from "./world.ts";

let w: World;
beforeEach(async () => {
	w = await world(["Done."]);
});
afterEach(() => w.close());

/** Gives `party` `role` in the project, as the owner does by Share. */
function setRole(party: Party, role: Role, workspace = w.home): Promise<unknown> {
	return as(w, w.owner, async (ctx) =>
		withTicks(await ctx.get(Workspace, { workspace }), "share")!.setRole({ party, role }, ctx),
	);
}

/** A session in the project, made by the owner; its agents' principal. */
async function session(name = "Desk"): Promise<{ readonly id: SessionId; readonly agents: PiRoamPrincipal }> {
	const by = { kind: "person", person: w.owner.person } as const;
	const made = await asServer(w, async (ctx) =>
		makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: w.home, name, input: { model: w.model }, by },
			ctx,
		),
	);
	const id = sessionOf(made.workspace);
	return { id, agents: { kind: "worker", session: id } };
}

it("lets a Viewer read, and neither change, switch, run nor see a secret; a Participant no more", async () => {
	const id = await automation(w, {});
	const eve = await person(w.t, { name: "Eve", in: [w.home], role: "viewer" }, context);
	const pat = await person(w.t, { name: "Pat", in: [w.home], role: "participant" }, context);
	const stranger = await person(w.t, { name: "Stranger" }, context);
	for (const who of [eve, pat]) {
		await holding(
			w,
			id,
			async (ref, ctx) => {
				assert.equal(ref.settings!.value.prompt, "Do it.");
				assert.match((await ref.preview!({}, ctx)).prompt, /Do it\./);
				for (const member of ["change", "switchOn", "runNow", "newSecret"] as const)
					assert.equal(ref[member], undefined, member);
			},
			{ who },
		);
	}
	await refused(
		holding(w, id, async () => {}, { who: stranger }),
		"forbidden",
	);
	// Nobody below Editor makes one either.
	await as(w, pat, async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: w.home });
		assert.ok(place.makes?.value.includes(AutomationKind.name) !== true);
	});
});

it("lists to each person what they may read, live", async () => {
	const id = await automation(w, {}, { name: "Seen" });
	const eve = await person(w.t, { name: "Eve" }, context);
	await as(w, eve, async (ctx) => {
		const mine = await ctx.get(MyAutomations, {});
		assert.deepEqual(mine.list.value, []);
		await setRole({ kind: "person", person: eve.person }, "viewer");
		await until(mine.list, (list) => list.length === 1, within("the automation", ctx));
		const [row] = mine.list.value as readonly ListedAutomation[];
		assert.deepEqual([row!.automation, row!.name, row!.mayEdit], [id, "Seen", false]);
		await setRole({ kind: "person", person: eve.person }, "editor");
		await until(mine.list, (list) => list[0]?.mayEdit === true, within("Edit", ctx));
		await setRole({ kind: "person", person: eve.person }, "none");
		await until(mine.list, (list) => list.length === 0, within("none", ctx));
	});
});

it("stops acting for a person who lost their place, and switches off after three failures in a row", async () => {
	const kim = await person(w.t, { name: "Kim", in: [w.home], role: "editor" }, context);
	const id = await automation(w, {});
	await holding(w, id, (ref, ctx) => ref.change!({ prompt: "Mine now." }, ctx), { who: kim });
	await holding(w, id, async (ref, ctx) => {
		assert.deepEqual(ref.status!.value.actsAs, { kind: "person", person: kim.person });
		await ref.runNow!({}, ctx);
		await untilRuns(w, id, (runs) => runs[0]?.status === "delivered");
		await setRole({ kind: "person", person: kim.person }, "viewer");
		// Run now says so at once; an event's run fails and counts.
		await refused(ref.runNow!({}, ctx), "forbidden", "noSessionsHere");
	});
	for (let call = 1; call <= 3; call++) {
		await asServer(w, async (ctx) => {
			const event = { source: "webhook", eventId: `e${call}`, data: {}, summary: "", bytes: 0, receivedAt: 0 };
			await (await ctx.get(AutomationsStore, {})).start(
				{ automation: id, name: "Job", event, test: false, quiet: false },
				ctx,
			);
		});
		await untilRuns(w, id, (runs) => runs.filter((run) => run.status === "failed").length === call);
	}
	// Each failure shows on the server's desktop, the last one saying it is off now.
	await soon(() => notified().length === 3);
	const [first, , last] = notified();
	assert.match(first!, /Automation run failed: Job\|/);
	assert.match(last!, /Automation switched off: Job\|.*3 failed runs in a row/);
	await holding(w, id, async (ref, ctx) => {
		await until(ref.enabled!, (on) => !on, within("off", ctx));
		assert.deepEqual([ref.status!.value.off, ref.status!.value.failures], ["failures", 3]);
		// The owner may start sessions here: switched on by them it acts for them, its failures forgotten.
		await ref.switchOn!({ on: true }, ctx);
		await until(ref.enabled!, (on) => on, within("on", ctx));
		assert.deepEqual(ref.status!.value.actsAs, { kind: "person", person: w.owner.person });
		assert.equal(ref.status!.value.failures, 0);
	});
});

it("runs an agents' automation in their own session, and elsewhere only once a person switched it on", async () => {
	const { id: desk, agents } = await session();
	const schedule = {
		kind: "schedule" as const,
		times: { kind: "once" as const, at: "2099-01-01T09:00", timeZone: "UTC" },
	};
	const make = (name: string, target: "new" | "one") =>
		as(w, agents, async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: desk });
			await until(place.state, () => place.makeThing !== undefined, within("Make", ctx));
			const input = { settings: settings(w, { source: schedule, target: { session: target, model: null } }) };
			return ids.thing(
				(await place.makeThing!({ kind: AutomationKind.name, name, input }, ctx)).thing,
				AutomationKind,
			);
		});
	const own = await make("Wake me", "one");
	const beside = await make("Beside", "new");
	const at = { who: agents, workspace: desk };
	await holding(
		w,
		own,
		async (ref, ctx) => {
			assert.equal(ref.enabled!.value, true);
			assert.equal(ref.newSecret, undefined, "a secret is a person's");
			await ref.runNow!({}, ctx);
			const [run] = await untilRuns(w, own, (runs) => runs[0]?.status === "delivered");
			assert.equal(run!.session, desk);
		},
		at,
	);
	await holding(
		w,
		beside,
		async (ref, ctx) => {
			assert.deepEqual([ref.enabled!.value, ref.status!.value.off], [false, "approval"]);
			await refused(ref.switchOn!({ on: true }, ctx), "forbidden", "noSessionsHere");
			await refused(ref.runNow!({}, ctx), "forbidden", "noSessionsHere");
		},
		at,
	);
	// The owner switches it on: it acts for them, and its sessions start beside the agents' own.
	await holding(
		w,
		beside,
		async (ref, ctx) => {
			await ref.switchOn!({ on: true }, ctx);
			await ref.runNow!({}, ctx);
			const [run] = await untilRuns(w, beside, (runs) => runs[0]?.status === "delivered");
			assert.notEqual(run!.session, desk);
		},
		{ workspace: desk },
	);
	// The agents change it: it acts with their rights again, which don't reach, so it is off.
	await holding(
		w,
		beside,
		async (ref, ctx) => {
			await ref.change!({ prompt: "Something else." }, ctx);
			await until(ref.enabled!, (on) => !on, within("off", ctx));
			assert.equal(ref.status!.value.off, "approval");
		},
		at,
	);
});

it("pauses all for an Editor of the Pi alone", async () => {
	const kim = await person(w.t, { name: "Kim", in: [w.home], role: "editor" }, context);
	const { pi, switches } = await asServer(w, async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SwitchesKind.name });
		return {
			pi: await (await ctx.get(Things, {})).pi({}, ctx),
			switches: await until(thing, (id) => id !== "", ctx),
		};
	});
	const hold = (who: PiRoamPrincipal, workspace: typeof pi) =>
		as(w, who, async (ctx) => {
			const held = await ctx.get(SwitchesKind.contract, { workspace, thing: switches });
			return Object.entries({ pause: held.pauseAll, import: held.importOhmydsh })
				.filter(([, member]) => member !== undefined)
				.map(([name]) => name);
		});
	assert.deepEqual(await hold(w.owner, pi), ["pause", "import"]);
	assert.deepEqual(await hold(kim, w.home), []);
});
