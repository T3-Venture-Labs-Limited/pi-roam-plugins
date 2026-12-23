// The add sheet's form of a new automation: a template to start from, then the editor's own rows. Its name starts as
// the template's; the sheet draws it and the one Make. A webhook's secret is made on its page afterwards.

import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	useMakeState,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import styles from "./automations.module.css";
import type { SettingsInput } from "./contract.ts";
import { type Draft, draftOf, settingsOf } from "./draft.ts";
import { AutomationFields } from "./fields.tsx";
import { messages } from "./messages.ts";
import { fromTemplate, TEMPLATES, type Template } from "./templates.ts";
import { myZone } from "./words.ts";

const INFO = ["info"] as const;

const LABELS = {
	briefing: "tplBriefing",
	webhook: "tplWebhook",
	github: "tplGithub",
	folder: "tplFolder",
	meeting: "tplMeeting",
	blank: "tplBlank",
} as const;

/** What a make of an automation hands over. */
type AutomationInput = { settings: SettingsInput; enabled?: boolean | undefined };

/** The form (see the file's head). */
export function AutomationMake({ workspace, onState }: MakeProps<AutomationInput>) {
	const { t } = useMessages(messages);
	const place = useWorkspace(workspace, INFO);
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	const inSession = info?.kind === SessionWorkspace.name;
	const [template, setTemplate] = useState<Template>("briefing");
	const [draft, setDraft] = useState<Draft>(() => started("briefing"));
	const said = useMemo(
		() => settingsOf(draft, { description: DESCRIPTIONS[template], now: Date.now() }),
		[draft, template],
	);
	const name = template === "blank" ? "" : t(LABELS[template]);
	useMakeState(onState, () => {
		if (said.kind === "ready") return { kind: "ready", input: { settings: said.settings }, name };
		const line = "prompt" in said.errors ? t("missingPrompt") : t("missingFields");
		return { kind: "missing", line, name };
	}, [said, name, t]);
	return (
		<div className={styles.page} data-automation-make="">
			<RowList>
				<PickRow<Template>
					data={{ "data-automation-field": "template" }}
					label={t("template")}
					onPick={(picked) => {
						setTemplate(picked);
						setDraft(started(picked));
					}}
					options={TEMPLATES.map((value) => ({ value, label: t(LABELS[value]) }))}
					presentation="dropdown"
					value={template}
				/>
			</RowList>
			<AutomationFields
				draft={draft}
				errors={{}}
				inSession={inSession}
				onChange={(change) => setDraft((now) => ({ ...now, ...change }))}
				settings={said.kind === "ready" ? said.settings : undefined}
				workspace={(inSession ? info?.parent : undefined) ?? workspace}
			/>
			{draft.kind === "webhook" && draft.auth !== "none" ? <RowNote>{t("secretAfter")}</RowNote> : null}
		</div>
	);
}

/** The form `template` starts. */
function started(template: Template): Draft {
	const now = Date.now();
	return draftOf(fromTemplate(template, now), myZone(), now);
}

/** What each template says its automation is for. */
const DESCRIPTIONS = Object.fromEntries(
	TEMPLATES.map((template) => [template, fromTemplate(template, 0).description]),
) as Record<Template, string>;
