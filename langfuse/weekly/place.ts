// The place of the weekly run, made once and never again when he removes it: a project "Weekly agent report", what lets
// its agents read every run, and the automation for Monday 09:00, switched off until he has seen a first report.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	contribute,
	type FacetHost,
	type FolderPath,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	sleep,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AutomationKind } from "superdao-automations/contract";
import { rowsOf } from "../catch-up.ts";
import { timeZone } from "../clock.ts";
import { Projects, ReaderKind } from "../contract.ts";
import { weekOf } from "../numbers.ts";
import { langfusePlugin } from "../plugin.ts";
import { RunsStore } from "../store.ts";
import { PROMPT } from "./instructions.ts";

const NAME = "Weekly agent report";
/** Kept before the project is made, so one a stop left behind is found again. */
const MAKING = "making";
/** After the project's id while what belongs in it is still to be made. */
const STARTED = ":started";
/** How long the Automations plugin may take to start; without it this is tried again at the next start. */
const TRIES = 24;
const AGAIN_MS = 5_000;

export function servePlace(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, langfusePlugin.id("making-place"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(RunsStore, {});
		const makePlace = async (things: Reference<typeof Things>, by: By, root: Ctx<PiRoamPrincipal>) => {
			const folder = join(runtime.value.dataDir, "plugin-data", langfusePlugin.name, "weekly");
			await mkdir(folder, { recursive: true });
			const { workspace } = await makeWorkspace(
				things,
				Project,
				{ workspace: await things.pi({}, root), name: NAME, input: { folder: folder as FolderPath }, by },
				root,
			);
			return workspace;
		};
		self.onLive((live) =>
			runtime.value.host.root(async (root) => {
				try {
					const kept = await store.place({}, root);
					if (kept !== "" && kept !== MAKING && !kept.endsWith(STARTED)) return;
					const things = await root.get(Things, {});
					const by = { kind: "person", person: await things.owner({}, root) } as const;
					let workspace = kept.endsWith(STARTED) ? (kept.slice(0, -STARTED.length) as WorkspaceId) : undefined;
					if (workspace === undefined) {
						const left =
							kept === MAKING
								? (await rowsOf(Projects.name, root)).find(({ name }) => name === NAME)
								: undefined;
						await store.placed({ workspace: MAKING }, root);
						workspace = left === undefined ? await makePlace(things, by, root) : (left.row as WorkspaceId);
						await store.placed({ workspace: `${workspace}${STARTED}` }, root);
					}
					// Both under a key: made a second time they are the same two.
					await makeThing(
						things,
						ReaderKind,
						{
							workspace,
							name: "Read every run",
							input: {},
							key: "weekly",
							by: { kind: "plugin", plugin: langfusePlugin.name },
						},
						root,
					);
					await makeAutomation(things, workspace, by, root);
					await store.placed({ workspace }, root);
				} catch (error) {
					if (root.abortSignal?.aborted === true) throw error;
					reportError("langfuse: making the weekly report's place", error, root);
				}
			}, live),
		);
	});
}

async function makeAutomation(
	things: Reference<typeof Things>,
	workspace: WorkspaceId,
	by: By,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const settings = {
		description: "Reads about 20 runs of the week and writes a report in your vault. It only suggests.",
		source: { kind: "schedule", times: { kind: "repeat", rule: mondays() } },
		prompt: PROMPT,
		target: {
			session: "new",
			model: await newestSonnet(workspace, root).catch(() => null),
			tools: "read",
			title: "",
			location: null,
		},
		limits: { perHour: 12, gapSeconds: 10, eventChars: 12_000, catchUpHours: 72 },
	} as const;
	for (let tries = 1; ; tries++) {
		try {
			await makeThing(
				things,
				AutomationKind,
				{ workspace, name: NAME, key: "agent-health-weekly", by, input: { enabled: false, settings } },
				root,
			);
			return;
		} catch (error) {
			// The Automations plugin starts beside this one, perhaps later.
			if (!isChordError(error, "invalid") || !/no kind/.test(String(error)) || tries === TRIES) throw error;
			await sleep(AGAIN_MS, root);
		}
	}
}

type By = { readonly kind: "person"; readonly person: PersonId };

/** Mondays at 09:00 on his clock, wherever he is. */
function mondays(): string {
	const zone = timeZone();
	const next = new Date(weekOf(Date.now(), zone, 0).to).toLocaleDateString("sv-SE", { timeZone: zone });
	return `DTSTART:${next.replaceAll("-", "")}T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO`;
}

/** Claude reads the runs well for less than the largest model; none offered there: the place's own default. */
async function newestSonnet(workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<ModelChoice | null> {
	const bounded = withAbortSignal(AbortSignal.timeout(20_000), root);
	const models = await root.get(SessionModels, { workspace, agents: "new" });
	try {
		await until(models.complete, (complete) => complete, bounded);
		const found = (await models.list!({}, bounded)).flatMap(({ provider, models: all }) =>
			all.flatMap(({ model }) => {
				// Anthropic's own name for it, as his Claude plan offers it; a router's has its maker before it.
				const version = /^claude-sonnet-(\d+)(?:[-.](\d{1,2}))?$/.exec(model);
				return version === null
					? []
					: [{ provider, model, at: Number(version[1]) * 100 + Number(version[2] ?? 0) }];
			}),
		);
		const best = found.sort((a, b) => b.at - a.at)[0];
		return best === undefined ? null : { provider: best.provider, model: best.model, thinking: "medium" };
	} finally {
		models.release();
	}
}
