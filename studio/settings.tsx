// The studio's Settings, for whoever holds Manage: the subscriptions it uses through Pi's own sign-ins; each provider's key
// (the owner's Secrets hold it: the form here is theirs, and Studio's page never sees a value), its address and model; OpenAI-compatible services; ComfyUI workflows; how agents'
// files are kept; and the import of ohmydsh's library.
import { Button, ButtonLink, Form, Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	AddIcon,
	AddThing,
	ErrorLine,
	InputRow,
	KeyIcon,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { SecretEditor } from "superdao-secrets/contract.web";
import type { Channel, SignInService, SignInStatus, SignIns, StudioConfig, StudioKind, Workflow } from "./contract.ts";
import { messages } from "./messages.ts";
import { channelKey } from "./own.ts";
import { signInKind } from "./sign-in-kinds.ts";
import { useStudio } from "./studio-view.tsx";

export const SETTINGS_READ = ["signIns"] as const;

type SettingsHeld = ThingSettingsProps<typeof StudioKind, typeof SETTINGS_READ>["held"];
type Manage = NonNullable<SettingsHeld["can"]["manage"]>;
/** The names of the keys that are in Secrets. */
type Keys = readonly string[];
type Patch = { readonly [F in keyof StudioConfig]?: StudioConfig[F] | null };

/** The text fields a sheet edits. */
type TextField = {
	[F in keyof StudioConfig]-?: NonNullable<StudioConfig[F]> extends string ? F : never;
}[keyof StudioConfig];

/** A field of a provider's sheet: its setting, its label and what stands there while it is empty. */
type Field = {
	readonly field: TextField;
	readonly label: "address" | "model" | "moreModels";
	readonly empty: "addressDefault" | "modelDefault" | "moreModelsHint";
};

const ADDRESS = (field: TextField): Field => ({ field, label: "address", empty: "addressDefault" });
const MODEL = (field: TextField): Field => ({ field, label: "model", empty: "modelDefault" });

/** The providers with a key: names are the services' own. */
const PROVIDERS: readonly {
	readonly id: string;
	readonly name: string;
	readonly key: string;
	readonly get: string;
	readonly fields: readonly Field[];
}[] = [
	{
		id: "openrouter",
		name: "OpenRouter",
		key: "OPENROUTER_API_KEY",
		get: "https://openrouter.ai/keys",
		fields: [ADDRESS("openrouterBaseURL")],
	},
	{
		id: "replicate",
		name: "Replicate",
		key: "REPLICATE_API_TOKEN",
		get: "https://replicate.com/account/api-tokens",
		fields: [{ field: "replicatePinned", label: "moreModels", empty: "moreModelsHint" }, ADDRESS("replicateBaseURL")],
	},
	{
		id: "google",
		name: "Google Gemini",
		key: "GEMINI_API_KEY",
		get: "https://aistudio.google.com/apikey",
		fields: [MODEL("googleModel"), ADDRESS("googleBaseURL")],
	},
	{
		id: "openai",
		name: "OpenAI",
		key: "OPENAI_API_KEY",
		get: "https://platform.openai.com/api-keys",
		fields: [MODEL("openaiModel"), ADDRESS("openaiBaseURL")],
	},
	{
		id: "xai",
		name: "xAI",
		key: "XAI_API_KEY",
		get: "https://console.x.ai",
		fields: [MODEL("xaiModel"), ADDRESS("xaiBaseURL")],
	},
];

/** The studio's Settings part (see the file's head). */
export function StudioSettings({ held, readOnly }: ThingSettingsProps<typeof StudioKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const manage = readOnly ? undefined : held.can.manage;
	if (manage === undefined) return <RowNote>{t("readOnlySettings")}</RowNote>;
	return <Loaded manage={manage} signIns={held.data.signIns} />;
}

function Loaded({ manage, signIns }: { readonly manage: Manage; readonly signIns: SignIns | undefined }) {
	const { overlap } = useAction(manage);
	// A key added in a terminal, or a plan changed elsewhere, is told to nobody: opening the settings looks again.
	useEffect(() => void overlap((ctx) => manage.lookAgain({}, ctx)), [manage, overlap]);
	const config = useWatch(manage.config);
	const keys = useWatch(manage.keys);
	return config === undefined || keys === undefined ? null : (
		<Editing config={config} keys={keys} manage={manage} signIns={signIns} />
	);
}

function Editing({
	manage,
	config,
	keys,
	signIns,
}: {
	readonly signIns: SignIns | undefined;
	readonly manage: Manage;
	readonly config: StudioConfig;
	readonly keys: Keys;
}) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [open, setOpen] = useState<string | undefined>();
	const save = (patch: Patch) => action.run((ctx) => manage.configure({ patch }, ctx));
	const channels = config.channels ?? [];
	const provider = PROVIDERS.find(({ id }) => id === open);
	const close = () => setOpen(undefined);
	return (
		<Stack align="stretch" data-studio-settings="" gap="medium">
			<SubscriptionsPart signIns={signIns} />
			<RowHeading>{t("providers")}</RowHeading>
			<RowNote>{t("providersNote")}</RowNote>
			<RowList>
				{PROVIDERS.map(({ id, name, key }) => (
					<ValueRow
						data={{ "data-studio-provider": id }}
						key={id}
						label={name}
						onChoose={() => setOpen(id)}
						value={<KeyText keys={keys} name={key} />}
					/>
				))}
			</RowList>
			{provider === undefined ? null : (
				<RowSheet Icon={KeyIcon} line={null} onClose={close} title={provider.name}>
					{() => (
						<Stack align="stretch" gap="medium">
							<KeyPart get={provider.get} keys={keys} name={provider.key} service={provider.name}>
								<FieldsForm config={config} fields={provider.fields} manage={manage} />
							</KeyPart>
						</Stack>
					)}
				</RowSheet>
			)}
			<RowHeading>{t("services")}</RowHeading>
			<RowNote>{t("servicesNote")}</RowNote>
			<RowList>
				{channels.map((channel) => (
					<ValueRow
						data={{ "data-studio-service": channel.id }}
						key={channel.id}
						label={channel.label}
						onChoose={() => setOpen(`service:${channel.id}`)}
						value={<KeyText keys={keys} name={channelKey(channel.id)} />}
					/>
				))}
				<ActionRow
					data={{ "data-studio-service-add": "" }}
					Icon={AddIcon}
					label={t("addService")}
					onChoose={() => setOpen("service:")}
				/>
			</RowList>
			{open?.startsWith("service:") === true ? (
				<RowSheet Icon={KeyIcon} line={null} onClose={close} title={t("service")}>
					{(controls) => (
						<ServiceForm
							channels={channels}
							close={controls.close}
							id={open.slice("service:".length)}
							keys={keys}
							manage={manage}
						/>
					)}
				</RowSheet>
			) : null}
			<ComfyPart config={config} manage={manage} />
			<RowHeading>{t("making")}</RowHeading>
			<RowList>
				<PickRow
					label={t("provider")}
					onPick={(value) => void save({ provider: value === "" ? null : value })}
					options={[
						{ value: "", label: t("providerBest") },
						...PROVIDERS.map(({ id, name }) => ({ value: id, label: name })),
						{ value: "openai-compat", label: t("services") },
						{ value: "comfyui", label: t("comfy") },
					]}
					presentation="dropdown"
					value={config.provider ?? ""}
				/>
				<SwitchRow
					checked={config.saveToFolder !== false}
					label={t("saveToFolder")}
					onChange={(on) => void save({ saveToFolder: on ? null : false })}
				/>
				<SwitchRow
					checked={config.captureAgentMedia !== false}
					label={t("capture")}
					onChange={(on) => void save({ captureAgentMedia: on ? null : false })}
				/>
				<SwitchRow
					checked={config.hyperframesNpx === true}
					label={t("hyperframesNpx")}
					onChange={(on) => void save({ hyperframesNpx: on ? true : null })}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			<FieldsForm
				config={config}
				fields={[
					{ field: "folder", label: "folder", empty: "studio" },
					{ field: "hyperframesCli", label: "hyperframes", empty: "hyperframesHint" },
				]}
				manage={manage}
			/>
			<ImportPart manage={manage} />
		</Stack>
	);
}

/** Whether key `name` is there, in words. */
function KeyText({ keys, name }: { readonly keys: Keys; readonly name: string }) {
	const { t } = useMessages(messages);
	const there = keys.includes(name);
	return <span data-studio-key={there ? "there" : "none"}>{t(there ? "keyThere" : "keyNone")}</span>;
}

/** Key `name` of `service`: whether it is there, and the Secrets plugin's form to add or change it, in the place of the rest (`children`). */
function KeyPart({
	name,
	service,
	get,
	keys,
	children,
}: {
	readonly children?: ReactNode;
	readonly name: string;
	readonly service: string;
	readonly get?: string;
	readonly keys: Keys;
}) {
	const { t } = useMessages(messages);
	const [editing, setEditing] = useState(false);
	const close = () => setEditing(false);
	if (editing) return <SecretEditor about={t("keyAbout", service)} name={name} onCancel={close} onDone={close} />;
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ValueRow label={t("key")} value={<KeyText keys={keys} name={name} />} />
			</RowList>
			<div className="studio-ends">
				{get === undefined ? null : (
					<ButtonLink hierarchy="tertiary" href={get} rel="noopener noreferrer" target="_blank">
						{t("getKey")}
					</ButtonLink>
				)}
				<Button data-studio-key-edit={name} hierarchy="secondary" onClick={() => setEditing(true)}>
					{t(keys.includes(name) ? "keyChange" : "keyAdd")}
				</Button>
			</div>
			{children}
		</Stack>
	);
}

/** The subscriptions, each with how it stands; a press signs in, or leads to where it is signed in again. */
function SubscriptionsPart({ signIns }: { readonly signIns: SignIns | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const studio = useStudio();
	const [adding, setAdding] = useState<SignInService | undefined>();
	const pi = studio.kind === "ready" ? studio.pi : undefined;
	const choose = (service: SignInService, { thing }: SignInStatus) => {
		if (thing === undefined) setAdding(service);
		else if (pi !== undefined) links.open({ kind: "thing", workspace: pi, thing }, { kind: "settings" });
	};
	const close = () => setAdding(undefined);
	return (
		<>
			<RowHeading>{t("subscriptions")}</RowHeading>
			<RowNote>{t("subscriptionsNote")}</RowNote>
			<RowList>
				{(["grok", "chatgpt"] as const).map((service) => {
					const status = signIns?.[service] ?? NO_SIGN_IN;
					return (
						<ValueRow
							data={{ "data-studio-sign-in": service }}
							key={service}
							label={t(service)}
							onChoose={() => choose(service, status)}
							value={
								<span data-studio-sign-in-state={status.state}>
									{t(status.state === "ready" ? READY[service] : STATE_WORDS[status.state])}
								</span>
							}
						/>
					);
				})}
			</RowList>
			{signIns?.chatgpt.state === "plan" ? <RowNote>{t("signInPlanNote")}</RowNote> : null}
			{signIns?.grok.state === "custom" || signIns?.chatgpt.state === "custom" ? (
				<RowNote>{t("signInCustomNote")}</RowNote>
			) : null}
			{adding === undefined || pi === undefined ? null : (
				<AddThing onAdded={close} onClose={close} start={{ kind: signInKind(adding).name }} workspace={pi} />
			)}
		</>
	);
}

const NO_SIGN_IN: SignInStatus = { state: "none" };
const READY = { grok: "signInReadyGrok", chatgpt: "signInReadyChatgpt" } as const;
const STATE_WORDS = {
	none: "signInNone",
	again: "signInAgain",
	plan: "signInPlan",
	custom: "signInCustom",
} as const;

type AnyField = {
	readonly field: TextField;
	readonly label: Field["label"] | "folder" | "hyperframes";
	readonly empty: Field["empty"] | "hyperframesHint" | "studio";
};

/** Text settings saved together; an emptied one goes back to its default. */
function FieldsForm({
	fields,
	config,
	manage,
}: {
	readonly fields: readonly AnyField[];
	readonly config: StudioConfig;
	readonly manage: Manage;
}) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [draft, setDraft] = useState<{ readonly [F in TextField]?: string }>({});
	const changed = fields.filter(({ field }) => (draft[field] ?? config[field] ?? "") !== (config[field] ?? ""));
	const save = async () => {
		if (changed.length === 0) return;
		const patch = Object.fromEntries(changed.map(({ field }) => [field, draft[field]?.trim() || null]));
		const done = await action.run((ctx) => manage.configure({ patch }, ctx));
		if (done.kind === "done") setDraft({});
	};
	return (
		<Form aria-label={t("settings")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				<RowList>
					{fields.map(({ field, label, empty }) => (
						<InputRow
							data={{ "data-studio-field": field }}
							key={field}
							label={t(label)}
							onChange={(value) => setDraft((all) => ({ ...all, [field]: value }))}
							placeholder={empty === "studio" ? empty : t(empty)}
							value={draft[field] ?? config[field] ?? ""}
						/>
					))}
				</RowList>
				<ErrorLine text={action.error} />
				<Stack align="end">
					<Button disabled={changed.length === 0} pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

/** An OpenAI-compatible service: a new one (`id` empty) or a change of one, with its key once it is there. */
function ServiceForm({
	id,
	channels,
	keys,
	manage,
	close,
}: {
	readonly id: string;
	readonly channels: readonly Channel[];
	readonly keys: Keys;
	readonly manage: Manage;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [known, setKnown] = useState(id);
	const channel = channels.find((each) => each.id === known);
	const [label, setLabel] = useState(channel?.label ?? "");
	const [baseURL, setBaseURL] = useState(channel?.baseURL ?? "");
	const [models, setModels] = useState(channel?.models.join(", ") ?? "");
	const names = models.split(/[\s,]+/).filter((name) => name !== "");
	const ready = label.trim() !== "" && baseURL.trim() !== "" && names.length > 0;
	const save = async () => {
		if (!ready) return;
		const own = known === "" ? newId(label, channels) : known;
		const next: Channel = { id: own, label: label.trim(), baseURL: baseURL.trim(), models: names };
		const all = known === "" ? [...channels, next] : channels.map((each) => (each.id === own ? next : each));
		const done = await action.run((ctx) => manage.configure({ patch: { channels: all } }, ctx));
		if (done.kind === "done") setKnown(own);
	};
	const remove = async () => {
		// Its key stays in Secrets, which are the owner's to delete from.
		const done = await action.run((ctx) =>
			manage.configure({ patch: { channels: channels.filter((each) => each.id !== known) } }, ctx),
		);
		if (done.kind === "done") close();
	};
	return (
		<Stack align="stretch" gap="medium">
			<Form aria-label={t("service")} onFormSubmit={() => void save()}>
				<Stack align="stretch" gap="small">
					<RowList>
						<InputRow
							data={{ "data-studio-service-field": "label" }}
							label={t("serviceName")}
							onChange={setLabel}
							value={label}
						/>
						<InputRow
							data={{ "data-studio-service-field": "address" }}
							label={t("address")}
							onChange={setBaseURL}
							placeholder="https://api.example.com/v1"
							value={baseURL}
						/>
						<InputRow
							data={{ "data-studio-service-field": "models" }}
							label={t("serviceModels")}
							onChange={setModels}
							placeholder={t("serviceModelsHint")}
							value={models}
						/>
					</RowList>
					{ready ? null : <RowNote>{t("serviceNeeds")}</RowNote>}
					<ErrorLine text={action.error} />
					<div className="studio-ends">
						{channel === undefined ? null : (
							<Button hierarchy="secondary" onClick={() => void remove()}>
								{t("removeService")}
							</Button>
						)}
						<Button data-studio-service-save="" disabled={!ready} pending={action.pending} type="submit">
							{t("save")}
						</Button>
					</div>
				</Stack>
			</Form>
			{channel === undefined ? null : <KeyPart keys={keys} name={channelKey(channel.id)} service={channel.label} />}
		</Stack>
	);
}

/** An id for a service named `label` that none of `channels` has. */
function newId(label: string, channels: readonly Channel[]): string {
	const base =
		label
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 30) || "service";
	let id = base;
	for (let at = 2; channels.some((channel) => channel.id === id); at++) id = `${base}-${at}`;
	return id;
}

/** ComfyUI: its address and the workflows imported from files. */
function ComfyPart({ config, manage }: { readonly config: StudioConfig; readonly manage: Manage }) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [bad, setBad] = useState(false);
	const file = useRef<HTMLInputElement>(null);
	const workflows = config.comfyuiWorkflows ?? [];
	const write = (all: readonly Workflow[]) =>
		action.run((ctx) => manage.configure({ patch: { comfyuiWorkflows: all } }, ctx));
	const imported = async (from: File) => {
		const json = await from.text();
		setBad(!isWorkflow(json));
		if (!isWorkflow(json)) return;
		const name = from.name.replace(/\.json$/i, "").slice(0, 100) || "workflow";
		await write([...workflows.filter((each) => each.name !== name), { name, json }]);
	};
	return (
		<>
			<RowHeading>{t("comfy")}</RowHeading>
			<RowNote>{t("comfyNote")}</RowNote>
			<RowList>
				{workflows.map(({ name }) => (
					<ValueRow
						control={
							<Button
								hierarchy="tertiary"
								onClick={() => void write(workflows.filter((each) => each.name !== name))}
							>
								{t("removeWorkflow")}
							</Button>
						}
						key={name}
						label={name}
					/>
				))}
				<ActionRow Icon={AddIcon} label={t("importWorkflow")} onChoose={() => file.current?.click()} />
			</RowList>
			<input
				accept=".json,application/json"
				hidden
				onChange={(event) => {
					const picked = event.target.files?.[0];
					event.target.value = "";
					if (picked !== undefined) void imported(picked);
				}}
				ref={file}
				type="file"
			/>
			<ErrorLine text={bad ? t("workflowBad") : action.error} />
			{workflows.length === 0 ? null : (
				<FieldsForm
					config={config}
					fields={[{ field: "comfyuiBaseURL", label: "address", empty: "addressDefault" }]}
					manage={manage}
				/>
			)}
		</>
	);
}

/** Whether `json` is a workflow in ComfyUI's API format: nodes by id, each with its class. */
function isWorkflow(json: string): boolean {
	try {
		const nodes: unknown = JSON.parse(json);
		return (
			nodes !== null &&
			typeof nodes === "object" &&
			!Array.isArray(nodes) &&
			Object.values(nodes).some((node) => node !== null && typeof node === "object" && "class_type" in node)
		);
	} catch {
		return false;
	}
}

/** The import of ohmydsh's library: what is there, then what came. */
function ImportPart({ manage }: { readonly manage: Manage }) {
	const { t } = useMessages(messages);
	const looking = useAction(manage);
	const importing = useAction(manage);
	const [line, setLine] = useState<ReactNode>(null);
	const [found, setFound] = useState(false);
	const look = async () => {
		const answer = await looking.run((ctx) => manage.importPreview({}, ctx));
		if (answer.kind !== "done") return;
		const preview = answer.value;
		setFound(preview !== null && preview.source.assets > 0);
		setLine(
			preview === null
				? t("importNone")
				: `${t("importFound", preview.source.assets, preview.source.collections)}. ${t("importHere", preview.here.assets)}.`,
		);
	};
	const run = async () => {
		const answer = await importing.run((ctx) => manage.importLibrary({}, ctx));
		if (answer.kind !== "done") return;
		const { added, after, missingFiles } = answer.value;
		setFound(false);
		setLine(
			`${t("importDone", added, after.assets)}${missingFiles === 0 ? "" : ` ${t("importMissing", missingFiles)}`}`,
		);
	};
	return (
		<>
			<RowHeading>{t("library")}</RowHeading>
			<RowNote>{t("importNote")}</RowNote>
			<RowList>
				<ActionRow
					data={{ "data-studio-import": "" }}
					disabled={looking.pending || importing.pending}
					label={t("importOhmydsh")}
					onChoose={() => void look()}
				/>
			</RowList>
			{line === null ? null : (
				<RowNote data={{ "data-studio-import-line": "" }}>
					<output>{line}</output>
				</RowNote>
			)}
			{found ? (
				<Stack align="end">
					<Button data-studio-import-run="" onClick={() => void run()} pending={importing.pending}>
						{t("importRun")}
					</Button>
				</Stack>
			) : null}
			<ErrorLine text={looking.error ?? importing.error} />
		</>
	);
}
