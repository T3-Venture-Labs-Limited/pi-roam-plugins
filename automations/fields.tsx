// The editor's rows: when an automation starts, what its agent does, where it runs and its limits. They draw a draft
// and hand each change up; whoever shows them saves it (the automation's page) or makes one from it (the add sheet).

import { TextArea } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type WorkspaceId, withCancel } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useId, useState } from "react";
import styles from "./automations.module.css";
import { useComputerZone } from "./computer-zone.ts";
import { MyAutomations, type SettingsInput, type Source, WEBHOOK_AUTHS, type WebhookAuth } from "./contract.ts";
import { type Draft, type DraftErrors, draftFollows, REPEATS, type Repeat, withFollows } from "./draft.ts";
import { WEEKDAYS } from "./engine/schedule-form.ts";
import { messages } from "./messages.ts";
import { atText, dayNames, zoneOf } from "./words.ts";

/** What the editor's rows take. */
export type FieldsProps = {
	readonly draft: Draft;
	/** Changes the fields given; without it everything is read only. */
	readonly onChange: ((change: Partial<Draft>) => void) | undefined;
	readonly errors: DraftErrors;
	/** Where the automation's sessions are made: its folders' machines, its models. */
	readonly workspace: WorkspaceId;
	/** It lives in a session: `one` wakes that session, with its own folder and model. */
	readonly inSession: boolean;
	/** The settings the draft says, once it says any. */
	readonly settings: SettingsInput | undefined;
};

/** Every row of the editor. */
export function AutomationFields(props: FieldsProps) {
	return (
		<>
			<WhenFields {...props} />
			<WhatFields {...props} />
			<WhereFields {...props} />
			<LimitFields {...props} />
		</>
	);
}

/** A section: its heading and its rows. */
export function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={styles.section}>
			<RowHeading>{title}</RowHeading>
			{children}
		</section>
	);
}

/** The one row kind's parts most rows share: a text field, read only as its value, with what is wrong under it. */
function TextField({
	field,
	label,
	hint,
	placeholder,
	draft,
	onChange,
	errors,
}: Pick<FieldsProps, "draft" | "onChange" | "errors"> & {
	readonly field: {
		[K in keyof Draft]: Draft[K] extends string ? (string extends Draft[K] ? K : never) : never;
	}[keyof Draft];
	readonly label: string;
	readonly hint?: string;
	readonly placeholder?: string;
}) {
	const { t } = useMessages(messages);
	const error = errors[field];
	const data = { "data-automation-field": field };
	if (onChange === undefined) return <ValueRow data={data} label={label} value={draft[field]} />;
	return (
		<>
			<InputRow
				data={data}
				label={label}
				onChange={(value) => onChange({ [field]: value })}
				value={draft[field]}
				{...(hint === undefined ? {} : { description: hint })}
				{...(placeholder === undefined ? {} : { placeholder })}
			/>
			{error === undefined ? null : <ErrorLine text={t(error === "number" ? "badNumber" : "required")} />}
		</>
	);
}

const KIND_LABELS = { schedule: "bySchedule", webhook: "byWebhook", file: "byFile" } as const;

function WhenFields(props: FieldsProps) {
	const { draft, onChange, settings } = props;
	const { t } = useMessages(messages);
	const kinds = (["schedule", "webhook", "file"] as const).map((value) => ({ value, label: t(KIND_LABELS[value]) }));
	return (
		<Section title={t("when")}>
			<RowList>
				<PickRow<Draft["kind"]>
					data={{ "data-automation-field": "kind" }}
					label={t("startsWith")}
					options={draft.kind === "composio" ? [...kinds, { value: "composio", label: t("byComposio") }] : kinds}
					presentation="dropdown"
					value={draft.kind}
					{...(onChange === undefined ? {} : { onPick: (kind) => onChange({ kind, ...toolsFor(kind, draft) }) })}
				/>
				{draft.kind === "schedule" ? <ScheduleRows {...props} /> : null}
				{draft.kind === "webhook" ? <WebhookRows {...props} /> : null}
				{draft.kind === "file" ? <FileRows {...props} /> : null}
			</RowList>
			{draft.kind === "schedule" ? <NextTimes source={settings?.source} /> : null}
			{draft.kind === "schedule" && draft.repeat !== "minutes" && draft.repeat !== "hours" && draftFollows(draft) ? (
				<FollowsNote />
			) : null}
			{draft.kind === "file" ? <RowNote>{t("existingNote")}</RowNote> : null}
			{draft.kind === "composio" && settings?.source.kind === "composio" ? (
				<RowNote>{t("composioNote", settings.source.trigger)}</RowNote>
			) : null}
		</Section>
	);
}

/**
 * What a run may do when its source changes to `kind`: an event from outside starts out able only to read, a schedule,
 * which nobody else writes to, with the normal tools. A choice made for the same sort of source stays.
 */
function toolsFor(kind: Draft["kind"], draft: Draft): Partial<Draft> {
	const outside = (each: Draft["kind"]) => each !== "schedule";
	return outside(kind) === outside(draft.kind) ? {} : { tools: outside(kind) ? "read" : "all" };
}

/** What following the computer's time zone means, with the zone it is in now. */
function FollowsNote() {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-automation-follows": "" }}>{t("zoneComputerHint", useComputerZone() ?? "")}</RowNote>;
}

const REPEAT_LABELS = {
	day: "repeatDay",
	weekday: "repeatWeekday",
	week: "repeatWeek",
	hours: "repeatHours",
	minutes: "repeatMinutes",
	once: "repeatOnce",
	rule: "repeatRule",
} as const;

function ScheduleRows(props: FieldsProps) {
	const { draft, onChange, errors } = props;
	const { t, locale } = useMessages(messages);
	const zones = useId();
	const timed = draft.repeat !== "minutes" && draft.repeat !== "hours" && draft.repeat !== "rule";
	const follows = draftFollows(draft);
	const zonePick = (
		<PickRow<"computer" | "fixed">
			data={{ "data-automation-field": "follows" }}
			label={t("timeZone")}
			options={[
				{ value: "computer", label: t("zoneComputer") },
				{ value: "fixed", label: t("zoneFixed") },
			]}
			presentation="dropdown"
			value={follows ? "computer" : "fixed"}
			{...(onChange === undefined
				? {}
				: { onPick: (picked) => onChange(withFollows(draft, picked === "computer")) })}
		/>
	);
	return (
		<>
			<PickRow<Repeat>
				data={{ "data-automation-field": "repeat" }}
				label={t("repeats")}
				options={REPEATS.map((value) => ({ value, label: t(REPEAT_LABELS[value]) }))}
				presentation="dropdown"
				value={draft.repeat}
				{...(onChange === undefined ? {} : { onPick: (repeat) => onChange({ repeat }) })}
			/>
			{draft.repeat === "once" ? (
				<NativeField error={errors.date !== undefined} field="date" label={t("date")} {...{ draft, onChange }} />
			) : null}
			{draft.repeat === "week" ? (
				<>
					<ValueRow
						control={
							<span className={styles.days}>
								{WEEKDAYS.map((day) => (
									<button
										aria-label={dayNames([day], locale ?? "en", true)}
										aria-pressed={draft.days.includes(day)}
										className={styles.day}
										data-automation-day={day}
										disabled={onChange === undefined}
										key={day}
										onClick={() =>
											onChange?.({
												days: draft.days.includes(day)
													? draft.days.filter((each) => each !== day)
													: [...draft.days, day],
											})
										}
										type="button"
									>
										{dayNames([day], locale ?? "en")}
									</button>
								))}
							</span>
						}
						label={t("days")}
					/>
					{errors.days === undefined ? null : <ErrorLine text={t("required")} />}
				</>
			) : null}
			{timed ? (
				<>
					<NativeField error={errors.time !== undefined} field="time" label={t("time")} {...{ draft, onChange }} />
					{zonePick}
					{follows ? null : (
						<>
							<NativeField
								error={errors.timeZone !== undefined}
								field="timeZone"
								label={t("zoneName")}
								list={zones}
								{...{ draft, onChange }}
							/>
							<datalist id={zones}>
								{ZONES.map((zone) => (
									<option key={zone} value={zone} />
								))}
							</datalist>
						</>
					)}
				</>
			) : null}
			{draft.repeat === "minutes" || draft.repeat === "hours" ? (
				<TextField field="count" label={t(draft.repeat === "minutes" ? "everyMinutes" : "everyHours")} {...props} />
			) : null}
			{draft.repeat === "rule" ? (
				<>
					<ValueRow label={t("rule")} />
					<TextArea
						aria-label={t("rule")}
						data-automation-field="rule"
						monospace
						onValueChange={(rule: string) => onChange?.({ rule })}
						placeholder={"DTSTART:20261224T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1"}
						readOnly={onChange === undefined}
						rows={3}
						value={draft.rule}
					/>
					{errors.rule === undefined ? null : <ErrorLine text={t("required")} />}
					{zonePick}
				</>
			) : null}
		</>
	);
}

/** The zones the browser knows, for the time zone's suggestions. */
const ZONES: readonly string[] = ["UTC", ...Intl.supportedValuesOf("timeZone")];

/** A row with one of the browser's own fields: a date, a time, or a zone with suggestions (`list`). */
function NativeField({
	field,
	label,
	list,
	draft,
	onChange,
	error,
}: Pick<FieldsProps, "draft" | "onChange"> & {
	readonly field: "date" | "time" | "timeZone";
	readonly label: string;
	readonly list?: string;
	readonly error: boolean;
}) {
	const { t } = useMessages(messages);
	if (onChange === undefined) return <ValueRow label={label} value={draft[field]} />;
	return (
		<>
			<ValueRow
				control={
					<input
						aria-invalid={error}
						aria-label={label}
						className={styles.field}
						data-automation-field={field}
						onChange={(event) => onChange({ [field]: event.currentTarget.value })}
						type={field === "timeZone" ? "text" : field}
						value={draft[field]}
						{...(list === undefined ? {} : { list })}
					/>
				}
				label={label}
			/>
			{error ? <ErrorLine text={t("required")} /> : null}
		</>
	);
}

const NO_READ = [] as const;

/** The next times a schedule gives, as the server reads it, or why it can't be read. */
function NextTimes({ source }: { readonly source: Source | undefined }) {
	const { t, locale } = useMessages(messages);
	const hold = useHeld(MyAutomations, {}, NO_READ);
	const ask = hold.kind === "ready" ? hold.held.plain.times : undefined;
	const times = source?.kind === "schedule" ? JSON.stringify(source.times) : undefined;
	// Asked again once the computer is in another zone.
	const computer = useComputerZone();
	const [shown, setShown] = useState<{
		readonly of: string;
		readonly times: readonly number[];
		readonly why: string;
	}>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: the server's answer changes with the computer's zone.
	useEffect(() => {
		if (ask === undefined || times === undefined) return;
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		// Asked once the typing rests: each keystroke makes another schedule.
		const timer = setTimeout(() => {
			ask({ times: JSON.parse(times), count: 3 }, context).then(
				(answer) => {
					if (context.abortSignal?.aborted === true) return;
					setShown(
						answer.kind === "times"
							? { of: times, times: answer.times, why: "" }
							: { of: times, times: [], why: answer.why },
					);
				},
				// The link went or the page left: the next change asks again.
				() => {},
			);
		}, 250);
		return () => {
			clearTimeout(timer);
			cancel();
		};
	}, [ask, times, computer]);
	if (shown === undefined || times === undefined) return null;
	if (shown.why !== "") return <ErrorLine text={t("badSchedule", shown.why)} />;
	const zone = zoneOf(source, computer);
	const text =
		shown.times.length === 0
			? t("noTimes")
			: shown.times.map((at) => atText(at, locale ?? "en", zone, "bare")).join(" · ");
	return (
		<RowNote data={{ "data-automation-times": shown.of === times ? "" : "old" }}>
			{`${zone === undefined ? t("nextTimes") : t("nextTimesIn", zone)}: ${text}`}
		</RowNote>
	);
}

const AUTH_LABELS = {
	token: "authToken",
	"hmac-sha256": "authHmac",
	"standard-webhooks": "authStandard",
	none: "authNone",
} as const;

function WebhookRows(props: FieldsProps) {
	const { draft, onChange } = props;
	const { t } = useMessages(messages);
	return (
		<>
			<PickRow<WebhookAuth>
				data={{ "data-automation-field": "auth" }}
				label={t("auth")}
				options={WEBHOOK_AUTHS.map((value) => ({ value, label: t(AUTH_LABELS[value]) }))}
				presentation="dropdown"
				value={draft.auth}
				{...(onChange === undefined ? {} : { onPick: (auth) => onChange({ auth }) })}
			/>
			<TextField field="events" hint={t("eventsHint")} label={t("events")} {...props} />
		</>
	);
}

function FileRows(props: FieldsProps) {
	const { t } = useMessages(messages);
	const { draft, onChange } = props;
	const conditional = draft.siblingFile !== "" || draft.siblingField !== "" || draft.siblingEquals !== "";
	return (
		<>
			<TextField field="folder" label={t("folder")} placeholder="~/Inbox" {...props} />
			<TextField field="pattern" hint={t("patternHint")} label={t("pattern")} placeholder="*.pdf" {...props} />
			<TextField field="settle" hint={t("settleHint")} label={t("settle")} {...props} />
			{onChange === undefined && !conditional ? null : (
				<>
					<ValueRow description={t("siblingHint")} label={t("sibling")} />
					<TextField field="siblingFile" label={t("siblingFile")} placeholder="metadata.json" {...props} />
					<TextField field="siblingField" label={t("siblingField")} placeholder="status" {...props} />
					<TextField field="siblingEquals" label={t("siblingEquals")} placeholder="completed" {...props} />
				</>
			)}
		</>
	);
}

function WhatFields({ draft, onChange, errors }: FieldsProps) {
	const { t } = useMessages(messages);
	return (
		<Section title={t("what")}>
			<TextArea
				aria-label={t("prompt")}
				className={styles.prompt}
				data-automation-field="prompt"
				onValueChange={(prompt: string) => onChange?.({ prompt })}
				placeholder={t("promptPlaceholder")}
				readOnly={onChange === undefined}
				value={draft.prompt}
			/>
			{errors.prompt === undefined ? null : <ErrorLine text={t("missingPrompt")} />}
			{onChange === undefined ? null : <Variables kind={draft.kind} />}
		</Section>
	);
}

/** The variables a prompt of this source may use. */
function Variables({ kind }: { readonly kind: Draft["kind"] }) {
	const { t } = useMessages(messages);
	const event = kind !== "schedule";
	const rows: (readonly [string, string])[] = [
		["{{automation}}", t("varAutomation")],
		["{{received_at}}", t("varReceived")],
	];
	if (event) rows.push(["{{event_fenced}}", t("varFenced")], ["{{event.title}}", t("varField")]);
	else rows.push(["{{scheduled_for}}", t("varScheduled")]);
	if (kind === "file") rows.push(["{{file.path}} {{file.name}} {{file.dirname}} {{file.dir}}", t("varFile")]);
	return (
		<details className={styles.variables}>
			<summary>{t("variables")}</summary>
			<dl>
				{rows.map(([name, says]) => (
					<div key={name} style={{ display: "contents" }}>
						<dt>
							<code>{name}</code>
						</dt>
						<dd>{says}</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

function WhereFields(props: FieldsProps) {
	const { draft, onChange, workspace, inSession } = props;
	const { t } = useMessages(messages);
	const held = useSessionModels(workspace, "new");
	const models = held.kind === "ready" ? held.rows : undefined;
	// A run waking the session it lives in takes that session's folder, model and name as they are.
	const own = !(inSession && draft.session === "one");
	return (
		<Section title={t("where")}>
			<RowList>
				<PickRow<Draft["session"]>
					data={{ "data-automation-field": "session" }}
					label={t("runsIn")}
					options={[
						{ value: "new", label: t("runsNew") },
						{ value: "one", label: t(inSession ? "runsHere" : "runsOne") },
					]}
					presentation="dropdown"
					value={draft.session}
					{...(onChange === undefined ? {} : { onPick: (session) => onChange({ session }) })}
				/>
				{own ? (
					<>
						<ValueRow
							control={
								<LocationPicker
									empty={messages.message("workFolderDefault")}
									look="row"
									onChange={onChange === undefined ? undefined : (location) => onChange({ location })}
									value={draft.location}
									workspace={workspace}
								/>
							}
							label={t("workFolder")}
						/>
						<ModelPicker
							models={models}
							value={draft.model}
							variant="rows"
							{...(onChange === undefined
								? {}
								: { onChange: (model) => onChange({ model }), onNone: () => onChange({ model: null }) })}
						/>
						{draft.model === null ? <RowNote>{t("modelDefault")}</RowNote> : null}
					</>
				) : null}
				<PickRow<Draft["tools"]>
					data={{ "data-automation-field": "tools" }}
					description={t(
						draft.tools === "read"
							? "toolsReadHint"
							: draft.kind === "schedule"
								? "toolsAllPlain"
								: "toolsAllHint",
					)}
					label={t("tools")}
					options={[
						{ value: "read", label: t("toolsRead") },
						{ value: "all", label: t("toolsAll") },
					]}
					presentation="dropdown"
					value={draft.tools}
					{...(onChange === undefined ? {} : { onPick: (tools) => onChange({ tools }) })}
				/>
				{own ? <TextField field="title" label={t("title")} placeholder={t("titlePlaceholder")} {...props} /> : null}
			</RowList>
		</Section>
	);
}

function LimitFields(props: FieldsProps) {
	const { t } = useMessages(messages);
	return (
		<Section title={t("limits")}>
			<RowList>
				{props.draft.kind === "schedule" ? (
					<TextField field="catchUp" hint={t("catchUpHint")} label={t("catchUp")} {...props} />
				) : (
					<>
						<TextField field="perHour" label={t("perHour")} {...props} />
						<TextField field="gap" label={t("gap")} {...props} />
						<TextField field="eventChars" label={t("eventChars")} {...props} />
					</>
				)}
			</RowList>
		</Section>
	);
}
