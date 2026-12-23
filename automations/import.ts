// Makes ohmydsh's schedules and triggers here (`ohmydsh.ts` reads them), each switched off, so nothing runs in both
// apps: a person switches each on here once it is off there. Importing again finds the same automations by their entry
// and keeps them as they are now.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	callerKeyOf,
	type EpochMs,
	epochNow,
	forbidden,
	type IdOf,
	isChordError,
	NO_TIME,
	type PersonId,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, OneThing, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { homeOf } from "./access.ts";
import { computerZone } from "./clock.ts";
import { AutomationKind, type ImportedRow } from "./contract.ts";
import { nextTimes, readSchedule } from "./engine/schedule.ts";
import { errorText } from "./engine/util.ts";
import { messages } from "./messages.ts";
import { offeredModels } from "./models.ts";
import { type DshModel, type Entry, readOhmydsh } from "./ohmydsh.ts";
import { AutomationsStore } from "./store.ts";

/** Where ohmydsh keeps its data, below the home folder. */
const DSH_FOLDER = ".dsh";

/**
 * Imports into place `workspace` for person `person`, as the server in `root`; `follow`: times of day follow this
 * computer's time zone. `found: false`: no ohmydsh in `home`.
 */
export async function importOhmydsh(
	{
		workspace: into,
		person,
		home,
		follow,
	}: { readonly workspace: WorkspaceId; readonly person: PersonId; readonly home: string; readonly follow: boolean },
	root: Ctx<PiRoamPrincipal>,
): Promise<{ found: boolean; rows: ImportedRow[] }> {
	const entries = await readOhmydsh(join(home, DSH_FOLDER), Date.now(), follow);
	if (entries === undefined) return { found: false, rows: [] };
	const things = await root.get(Things, {});
	const { workspace, sessionsIn } = await homeOf(into, root);
	// Made as the server, for them: what a make of theirs there would be asked.
	const callerKey = callerKeyOf({ kind: "person", person });
	const there = await things.answerOf({ workspace, thing: workspace, callerKey }, root);
	if (there?.makes?.includes(AutomationKind.name) !== true)
		throw forbidden("automations: you may not make automations there", { message: messages.message("noMakeHere") });
	const models = await offeredModels(sessionsIn, root);
	const rows: ImportedRow[] = [];
	for (const entry of entries) {
		try {
			rows.push(await made(entry, { workspace, person, models }, root));
		} catch (error) {
			// One that can't be made leaves the others: it says why in its own row.
			if (root.abortSignal?.aborted === true) throw error;
			const why = isChordError(error) ? error.message.replace(/^automations: /, "") : errorText(error);
			rows.push({ name: entry.name, outcome: "left-out", notes: [why], nextAt: NO_TIME, timeZone: "" });
		}
	}
	return { found: true, rows };
}

async function made(
	entry: Entry,
	at: { readonly workspace: WorkspaceId; readonly person: PersonId; readonly models: readonly ProviderRows[] },
	root: Ctx<PiRoamPrincipal>,
): Promise<ImportedRow> {
	if (entry.kind === "left-out")
		return { name: entry.name, outcome: "left-out", notes: [entry.why], nextAt: NO_TIME, timeZone: "" };
	const things = await root.get(Things, {});
	const store = await root.get(AutomationsStore, {});
	const automation = thingIdFor(await things.pi({}, root), AutomationKind, entry.key);
	const { source } = entry;
	const here = computerZone();
	const next = source.kind === "schedule" ? nextTimes(source.times, epochNow(), 1, here)[0] : undefined;
	const shown = {
		name: entry.name,
		automation,
		nextAt: (next ?? NO_TIME) as EpochMs,
		timeZone: source.kind === "schedule" ? readSchedule(source.times, here).timeZone : "",
	};
	if ((await things.nameOf({ thing: automation }, root)) !== null)
		return { ...shown, outcome: "kept", notes: ["It was imported before and is kept as it is now."] };
	const notes = [...entry.notes];
	const model = modelFor(entry.model, at.models, notes);
	const folder = await folderFor(entry.folder, notes);
	const device = (await root.get(OneThing, { kind: ThisDevice.name })).thing;
	const machine = (await until(device, (id) => id !== "", root)) as IdOf<typeof ThisDevice>;
	await makeThing(
		things,
		AutomationKind,
		{
			workspace: at.workspace,
			name: entry.name,
			key: entry.key,
			by: { kind: "person", person: at.person },
			input: {
				enabled: false,
				settings: {
					description: entry.description,
					source,
					prompt: entry.prompt,
					limits: entry.limits,
					target: {
						session: entry.session,
						model,
						tools: entry.tools,
						title: entry.title,
						location: folder === undefined ? null : { machine, folder },
					},
				},
			},
		},
		root,
	);
	await store.switchOn({ automation, on: false, off: "imported" }, root);
	return { ...shown, outcome: "made", notes };
}

/** `folder` when it is there; said in `notes` when it isn't. */
async function folderFor(folder: string | undefined, notes: string[]): Promise<string | undefined> {
	if (folder === undefined) return undefined;
	if ((await stat(folder).catch(() => undefined))?.isDirectory() === true) return folder;
	notes.push(`Its folder ${folder} isn't there; it works in the place's default folder.`);
	return undefined;
}

/** A name as it is compared: its letters and digits (`Claude Sonnet 5.5` is `claude-sonnet-5-5`). */
const folded = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The model here that DSH's `asked` names, by its id or name; which one, or that there is none, said in `notes`. */
export function modelFor(
	asked: DshModel | undefined,
	offered: readonly ProviderRows[],
	notes: string[],
): ModelChoice | null {
	if (asked === undefined) return null;
	const wanted = folded(asked.model);
	const matches = offered.flatMap((provider) =>
		provider.models
			.filter((model) => {
				const id = folded(model.model.split("/").at(-1) ?? model.model);
				return id === wanted || folded(model.name) === wanted;
			})
			.map((model) => ({ provider, model })),
	);
	const [found] = matches;
	if (found === undefined) {
		notes.push(`Its model ${asked.provider}/${asked.model} isn't offered here; it uses the place's default model.`);
		return null;
	}
	const thinking = THINKING_LEVELS.find((level) => level === asked.effort) ?? "medium";
	notes.push(`Its model ${asked.model} is ${found.model.name} of ${found.provider.name} here, thinking ${thinking}.`);
	return { provider: found.provider.provider, model: found.model.model, thinking };
}
