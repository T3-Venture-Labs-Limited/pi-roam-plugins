// An automation's settings checked and made ready to store: its schedule read (its rule trimmed, its zone's own name),
// its folder found on its machine, its watched folder and pattern sound. What is wrong is refused in words.

import { type Caller, type Ctx, invalid, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import { homeOf } from "./access.ts";
import { computerZone } from "./clock.ts";
import type { Settings, SettingsChange, SettingsInput, Source } from "./contract.ts";
import { readSchedule, ScheduleError, type ScheduleTimes } from "./engine/schedule.ts";
import { messages } from "./messages.ts";

/** `asked` as an automation living in `workspace` stores it, asked by `caller`; read as the server in `root`. */
export async function checkedSettings(
	asked: SettingsInput,
	{ workspace, caller }: { readonly workspace: WorkspaceId; readonly caller: Caller },
	root: Ctx<PiRoamPrincipal>,
): Promise<Settings> {
	const source = checkedSource(asked.source);
	if (asked.prompt.trim() === "")
		throw invalid("args", "automations: the prompt is empty", { message: messages.message("noPrompt") });
	const { location } = asked.target;
	if (location === null) return { ...asked, source, target: { ...asked.target, location } };
	const home = await homeOf(workspace, root);
	const things = await root.get(Things, {});
	// The machine rule first: a folder is looked for only where the asker may work.
	checkMachine(location.machine, caller, await machineAnswer(things, home.sessionsIn, location.machine, caller, root));
	const placed = await placedLocation(home.sessionsIn, location, root);
	return { ...asked, source, target: { ...asked.target, location: placed } };
}

/** `source` checked: its schedule in its canonical form, a webhook's event names trimmed, a file's folder and name glob. */
export function checkedSource(source: Source): Source {
	switch (source.kind) {
		case "schedule":
			return { kind: "schedule", times: storedTimes(source.times) };
		case "webhook":
			return { ...source, events: [...new Set(source.events.map((event) => event.trim()).filter((e) => e !== ""))] };
		case "file": {
			const folder = source.folder.trim().replace(/(?<=.)\/+$/, "");
			if (!(folder.startsWith("/") || folder === "~" || folder.startsWith("~/")))
				throw invalid("args", "automations: `folder` must be a full path, or start with ~/", {
					message: messages.message("folderNotFull"),
				});
			const pattern = source.pattern.trim();
			if (pattern === "" || pattern.includes("/"))
				throw invalid("args", "automations: `pattern` is a glob on a file's name, without `/`", {
					message: messages.message("patternIsName"),
				});
			if (source.sibling?.file.includes("/"))
				throw invalid("args", "automations: `sibling.file` is a file's name beside the matched one", {
					message: messages.message("patternIsName"),
				});
			return { ...source, folder, pattern };
		}
		case "composio":
			return source;
	}
}

/** `times` as stored; refused in words when it can't be read. */
export function storedTimes(times: ScheduleTimes): ScheduleTimes {
	try {
		return readSchedule(times, computerZone()).stored;
	} catch (error) {
		if (!(error instanceof ScheduleError)) throw error;
		throw invalid("args", `automations: ${error.message}`, {
			message: messages.message("badSchedule", error.message),
		});
	}
}

/** Refuses switching `source` on when nothing could ever start it. */
export function checkRunnable(source: Source): void {
	if (source.kind === "composio")
		throw invalid("args", "automations: Composio events can't start runs here yet; choose another source", {
			message: messages.message("noComposio"),
		});
	if (source.kind === "schedule" && readSchedule(source.times, computerZone()).next(Date.now()) === undefined)
		throw invalid("args", "automations: this schedule has no time left in the future", {
			message: messages.message("noTimeLeft"),
		});
}

/** `settings` with `change` over them: each field given in place of its own. */
export function changed(settings: Settings, change: SettingsChange): SettingsInput {
	return {
		description: change.description ?? settings.description,
		source: change.source ?? settings.source,
		target: change.target ?? settings.target,
		prompt: change.prompt ?? settings.prompt,
		limits: change.limits ?? settings.limits,
	};
}
