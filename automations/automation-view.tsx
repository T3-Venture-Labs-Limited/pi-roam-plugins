// One automation's page: how it stands (its switch, its next time, why it is off), its editor, its webhook and its
// runs. What a person typed stays in the page until they save it; a change someone else made meanwhile shows where
// nothing is typed.

import { Button, ButtonLink, IconButton, Notice } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArrowBackIcon,
	ErrorLine,
	RowList,
	RowNote,
	SettingsIcon,
	SheetFrame,
	SwitchRow,
	type ThingViewProps,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useMessageText,
	usePerson,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import styles from "./automations.module.css";
import { useComputerZone } from "./computer-zone.ts";
import type { AutomationKind, SettingsInput, Status } from "./contract.ts";
import { type Draft, type DraftErrors, draftOf, sameDraft, settingsOf } from "./draft.ts";
import { AutomationFields } from "./fields.tsx";
import { messages } from "./messages.ts";
import { Runs } from "./runs.tsx";
import { WebhookCard } from "./webhook-card.tsx";
import { usePageHref } from "./where.ts";
import { atText, myZone, offText, whenText, zoneOf } from "./words.ts";

/** What the page reads. */
export const AUTOMATION_READ = ["settings", "enabled", "status", "name"] as const;

const INFO = ["info"] as const;

const NO_ERRORS: DraftErrors = {};

/** One automation (see the file's head). */
export function AutomationScreen({
	held,
	workspace,
	thing,
}: ThingViewProps<typeof AutomationKind, typeof AUTOMATION_READ>) {
	const { settings, enabled, status, name } = held.data;
	const edit = held.can.edit;
	const { t } = useMessages(messages);
	const place = useWorkspace(workspace, INFO);
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	const inSession = info?.kind === SessionWorkspace.name;
	const sessionsIn = (inSession ? info?.parent : undefined) ?? workspace;
	// The form of what is stored: made again only when that changes.
	const base = useMemo(() => draftOf(settings, myZone(), Date.now()), [settings]);
	const [typed, setTyped] = useState<Draft>();
	const [errors, setErrors] = useState<DraftErrors>(NO_ERRORS);
	const draft = typed ?? base;
	const dirty = typed !== undefined && !sameDraft(typed, base);
	const said = useMemo(
		() => settingsOf(draft, { description: settings.description, stored: settings.source, now: Date.now() }),
		[draft, settings],
	);
	const save = useAction(held);
	const sheet = useSheet();

	const onSave = async () => {
		if (edit === undefined) return;
		if (said.kind === "wrong") return setErrors(said.errors);
		const sent = draft;
		const result = await save.run((ctx) => edit.change(said.settings, ctx));
		if (result.kind !== "done") return;
		setErrors(NO_ERRORS);
		// Typed on since: what is typed stays, to be saved next.
		setTyped((now) => (now === sent ? undefined : now));
	};

	const back = usePageHref();
	const links = useLinks();
	return (
		<div className={styles.page} data-automation-view="">
			<div className={styles.crumb}>
				<div className={styles.head}>
					<ButtonLink
						data-automations-back=""
						hierarchy="tertiary"
						href={back({ tab: "all" })}
						iconStart={<ArrowBackIcon />}
					>
						{t("app")}
					</ButtonLink>
					<IconButton
						aria-label={t("settings")}
						hierarchy="tertiary"
						onClick={() => links.open({ kind: "thing", workspace, thing }, { kind: "settings" })}
					>
						<SettingsIcon />
					</IconButton>
				</div>
				<h1 className={styles.title} data-automation-name="">
					{name}
				</h1>
			</div>
			<Standing enabled={enabled} held={held} onPreview={() => sheet.open("preview")} status={status} />
			<AutomationFields
				draft={draft}
				errors={errors}
				inSession={inSession}
				onChange={
					edit === undefined
						? undefined
						: (change) => {
								setTyped((now) => ({ ...(now ?? base), ...change }));
								setErrors((now) => withoutThose(now, change));
							}
				}
				settings={said.kind === "ready" ? said.settings : undefined}
				workspace={sessionsIn}
			/>
			{settings.source.kind === "webhook" ? (
				<WebhookCard
					auth={settings.source.auth}
					events={settings.source.events}
					hint={status.secretHint}
					newSecret={held.can.secret?.newSecret}
					path={status.hookPath}
				/>
			) : null}
			<Runs automation={thing} />
			{dirty || save.error !== undefined ? (
				<div className={styles.save} data-automation-save-bar="">
					<ErrorLine text={save.error ?? (Object.keys(errors).length > 0 ? t("fixFields") : undefined)} />
					<Button
						hierarchy="tertiary"
						onClick={() => {
							setTyped(undefined);
							setErrors(NO_ERRORS);
						}}
					>
						{t("discard")}
					</Button>
					<Button data-automation-save="" hierarchy="primary" onClick={() => void onSave()} pending={save.pending}>
						{t("save")}
					</Button>
				</div>
			) : null}
			{sheet.isOpen("preview") ? (
				<PreviewSheet
					change={dirty && said.kind === "ready" ? said.settings : undefined}
					onClose={sheet.close}
					preview={held.can.read?.preview}
				/>
			) : null}
		</div>
	);
}

/** `errors` without those of the fields `change` changes. */
function withoutThose(errors: DraftErrors, change: Partial<Draft>): DraftErrors {
	if (!Object.keys(change).some((field) => field in errors)) return errors;
	return Object.fromEntries(Object.entries(errors).filter(([field]) => !(field in change)));
}

/** How it stands: its switch, when it runs next, whom it acts for, why it is off, and Run now. */
function Standing({
	held,
	enabled,
	status,
	onPreview,
}: {
	readonly held: ThingViewProps<typeof AutomationKind, typeof AUTOMATION_READ>["held"];
	readonly enabled: boolean;
	readonly status: Status;
	readonly onPreview: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const say = useMessageText();
	const edit = held.can.edit;
	const { source } = held.data.settings;
	const toggle = useAction(held);
	const run = useAction(held);
	const language = locale ?? "en";
	const off = enabled ? undefined : offText(status.off);
	const zone = zoneOf(source, useComputerZone());
	const next =
		status.nextAt > 0
			? t("nextRun", atText(status.nextAt, language, zone))
			: enabled && source.kind === "schedule"
				? t("noNext")
				: say(whenText(source, language));
	return (
		<section className={styles.section}>
			{status.paused ? <Callout semantic="warning">{t("pausedAll")}</Callout> : null}
			{off === undefined ? null : <Callout semantic="information">{say(off)}</Callout>}
			{source.kind === "webhook" && source.auth !== "none" && status.secretHint === "" ? (
				<Callout semantic="information">{t("needsSecret")}</Callout>
			) : null}
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-automation-switch": enabled ? "on" : "off" }}
					description={<span data-automation-next="">{next}</span>}
					disabled={toggle.pending}
					label={t(enabled ? "on" : "off")}
					{...(edit === undefined
						? {}
						: { onChange: (on) => void toggle.run((ctx) => edit.switchOn({ on }, ctx)) })}
				/>
			</RowList>
			<ErrorLine text={toggle.error} />
			<div className={styles.head}>
				<ActsAs status={status} />
				<span className={styles.actions}>
					<Button data-automation-preview="" hierarchy="tertiary" onClick={onPreview}>
						{t("preview")}
					</Button>
					{edit === undefined ? null : (
						<Button
							data-automation-run-now=""
							hierarchy="secondary"
							onClick={() => void run.run((ctx) => edit.runNow({}, ctx))}
							pending={run.pending}
						>
							{t("runNow")}
						</Button>
					)}
				</span>
			</div>
			<ErrorLine text={run.error} />
		</section>
	);
}

/** Whose rights its runs have. */
function ActsAs({ status }: { readonly status: Status }) {
	const { t } = useMessages(messages);
	const person = status.actsAs.kind === "person" ? status.actsAs.person : undefined;
	const me = useMe();
	const mine = person !== undefined && me?.kind === "person" && me.person === person;
	const named = usePerson(mine ? undefined : person, INFO);
	if (person === undefined) return <p className={styles.quiet}>{t("actsAsAgent")}</p>;
	if (mine) return <p className={styles.quiet}>{t("actsAsYou")}</p>;
	return (
		<p className={styles.quiet}>
			{named.kind === "ready" ? t("actsAsPerson", named.held.data.info.name) : t("actsAsOther")}
		</p>
	);
}

/** A line that stands out: a warning or something to know. */
export function Callout({
	semantic,
	children,
}: {
	readonly semantic: "warning" | "information";
	readonly children: string;
}) {
	return (
		<Notice.Root data-automation-callout="" live={false} semantic={semantic}>
			<Notice.Icon />
			<Notice.Title>{children}</Notice.Title>
		</Notice.Root>
	);
}

/** `AutomationKind.preview` as the page calls it. */
type PreviewCall = (args: { change?: SettingsInput }, ctx: Context) => Promise<{ prompt: string; title: string }>;

/** The exact text a run would send, for what the form says now. */
function PreviewSheet({
	preview,
	change,
	onClose,
}: {
	readonly preview: PreviewCall | undefined;
	readonly change: SettingsInput | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [shown, setShown] = useState<{ readonly prompt: string; readonly title: string }>();
	const { overlap } = action;
	useEffect(() => {
		if (preview === undefined) return;
		void overlap(async (ctx) => setShown(await preview(change === undefined ? {} : { change }, ctx)));
	}, [preview, change, overlap]);
	return (
		<SheetFrame onClose={onClose} title={t("previewTitle")}>
			{shown === undefined ? (
				action.error === undefined ? (
					<RowNote>{t("loading")}</RowNote>
				) : null
			) : (
				<>
					<RowNote>{t("previewName", shown.title)}</RowNote>
					<pre className={styles.preview} data-automation-preview-text="">
						{shown.prompt}
					</pre>
				</>
			)}
			<ErrorLine text={action.error} />
		</SheetFrame>
	);
}
