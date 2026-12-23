// The owner's list: each secret's name and what it is for, with Show, Copy, Change and Delete. A value is asked for
// when one of the first two is pressed, kept only while it shows (30 seconds, or until another shows or the list
// closes), and copied without showing.

import { Button, IconButton, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import {
	AddIcon,
	CheckIcon,
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	KeyIcon,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { CopyIcon } from "./copy-icon.tsx";
import { messages } from "./messages.ts";
import { OwnSecrets, type SecretInfo } from "./own.ts";
import { type HeldSecrets, SecretForm } from "./secret-form.tsx";
import styles from "./secrets.module.css";

/** How long a value shows. */
export const SHOWN_MS = 30_000;

/** How long a copy says that it worked. */
const COPIED_MS = 2_000;

const NO_READ = [] as const;
const SHEET = "secrets";

/** Whether the page is the owner's. */
function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** The button in the coding app's sidebar: the list opens over the page, which stays as it is. */
export function SecretsRailButton() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const sheet = useSheet();
	if (!owner) return null;
	return (
		<>
			<Button data-secrets-rail="" hierarchy="tertiary" iconStart={<KeyIcon />} onClick={() => sheet.open(SHEET)}>
				{t("secrets")}
			</Button>
			{sheet.isOpen(SHEET) ? <SecretsSheet onClose={sheet.close} /> : null}
		</>
	);
}

/** The same list from Settings, under This Pi. */
export function SecretsSettingRow() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const sheet = useSheet();
	if (!owner) return null;
	return (
		<>
			<ValueRow
				data={{ "data-secrets-setting": "" }}
				Icon={KeyIcon}
				label={t("secrets")}
				onChoose={() => sheet.open(SHEET)}
			/>
			{sheet.isOpen(SHEET) ? <SecretsSheet onClose={sheet.close} /> : null}
		</>
	);
}

function SecretsSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnSecrets, {}, NO_READ);
	return (
		<SheetFrame onClose={onClose} title={t("secrets")}>
			{hold.kind === "ready" ? (
				<Secrets held={hold.held} />
			) : hold.kind === "loading" ? (
				<Text>{t("loading")}</Text>
			) : (
				<ErrorLine text={hold.kind === "failed" ? hold.error : t("requestOwner")} />
			)}
		</SheetFrame>
	);
}

function Secrets({ held }: { readonly held: HeldSecrets }) {
	const { t } = useMessages(messages);
	const reading = useAction(held);
	const { overlap } = reading;
	const [rows, setRows] = useState<readonly SecretInfo[]>();
	/** The form open now: for a new secret (`null`) or one there is. */
	const [form, setForm] = useState<SecretInfo | null>();
	const load = useCallback(async () => {
		const read = await overlap((ctx) => held.plain.list({}, ctx));
		if (read.kind === "done") setRows(read.value);
	}, [held, overlap]);
	useEffect(() => void load(), [load]);
	if (form !== undefined) {
		const close = () => setForm(undefined);
		return (
			<SecretForm
				editing={form ?? undefined}
				held={held}
				key={form?.name ?? ""}
				onCancel={close}
				onDone={() => {
					close();
					void load();
				}}
			/>
		);
	}
	return (
		<Stack align="stretch" gap="medium">
			<Text>{t("about")}</Text>
			{reading.error === undefined ? null : (
				<Stack align="start" gap="small">
					<ErrorLine text={reading.error} />
					<Button hierarchy="secondary" onClick={() => void load()} pending={reading.pending}>
						{t("again")}
					</Button>
				</Stack>
			)}
			{rows === undefined ? (
				reading.error === undefined ? (
					<Text>{t("loading")}</Text>
				) : null
			) : rows.length === 0 ? (
				<Text data-secrets-none="">{t("none")}</Text>
			) : (
				<Rows held={held} onChanged={load} onEdit={setForm} rows={rows} />
			)}
			<Stack align="start">
				<Button data-secrets-add="" iconStart={<AddIcon />} onClick={() => setForm(null)}>
					{t("add")}
				</Button>
			</Stack>
		</Stack>
	);
}

/** The rows; one value shows at a time. */
function Rows({
	held,
	rows,
	onChanged,
	onEdit,
}: {
	readonly held: HeldSecrets;
	readonly rows: readonly SecretInfo[];
	readonly onChanged: () => Promise<void>;
	readonly onEdit: (secret: SecretInfo) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [shown, setShown] = useState<{ readonly name: string; readonly value: string }>();
	const [copied, setCopied] = useState<{ readonly name: string; readonly worked: boolean }>();
	useEffect(() => {
		if (shown === undefined) return;
		const timer = setTimeout(() => setShown(undefined), SHOWN_MS);
		return () => clearTimeout(timer);
	}, [shown]);
	useEffect(() => {
		if (copied?.worked !== true) return;
		const timer = setTimeout(() => setCopied(undefined), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);

	const show = async (name: string) => {
		setCopied(undefined);
		if (shown?.name === name) return setShown(undefined);
		const read = await action.run((ctx) => held.plain.read({ name }, ctx));
		if (read.kind === "done") setShown({ name, value: read.value.value });
	};
	const copy = async (name: string) => {
		setCopied(undefined);
		const read = await action.run((ctx) => held.plain.read({ name }, ctx));
		if (read.kind !== "done") return;
		setCopied({ name, worked: await toClipboard(read.value.value) });
	};
	return (
		<Stack align="stretch" gap="small">
			<ul className={styles.list}>
				{rows.map((secret) => {
					const { name, description } = secret;
					const isShown = shown?.name === name;
					const isCopied = copied?.name === name && copied.worked;
					return (
						<li className={styles.row} data-secrets-row={name} key={name}>
							<span className={styles.words}>
								<InlineCode className={styles.name}>{name}</InlineCode>
								{description === "" ? null : <Text className={styles.about}>{description}</Text>}
							</span>
							<span className={styles.acts}>
								<IconButton
									density="default"
									aria-label={isShown ? t("hide", name) : t("show", name)}
									aria-pressed={isShown}
									data-secrets-show={name}
									hierarchy="tertiary"
									onClick={() => void show(name)}
								>
									{isShown ? <VisibilityOffIcon /> : <VisibilityIcon />}
								</IconButton>
								<IconButton
									density="default"
									aria-label={isCopied ? t("copied", name) : t("copy", name)}
									data-secrets-copy={name}
									hierarchy="tertiary"
									onClick={() => void copy(name)}
								>
									{isCopied ? <CheckIcon /> : <CopyIcon />}
								</IconButton>
								<IconButton
									density="default"
									aria-label={t("edit", name)}
									data-secrets-edit={name}
									hierarchy="tertiary"
									onClick={() => onEdit(secret)}
								>
									<EditIcon />
								</IconButton>
								<ConfirmPopover
									act={t("removeAct")}
									data={{ "data-secrets-remove-ask": name }}
									onConfirm={async (ctx) => {
										await held.plain.remove({ name }, ctx);
										await onChanged();
									}}
									text={t("removeText")}
									title={t("removeTitle", name)}
									trigger={
										<IconButton
											density="default"
											aria-label={t("remove", name)}
											data-secrets-remove={name}
											hierarchy="tertiary"
										>
											<DeleteIcon />
										</IconButton>
									}
								/>
							</span>
							{isShown ? (
								<pre className={styles.value} data-secrets-shown={name}>
									{shown.value}
								</pre>
							) : null}
						</li>
					);
				})}
			</ul>
			<ErrorLine text={copied?.worked === false ? t("notCopied") : action.error} />
		</Stack>
	);
}

/** Puts `value` on the clipboard; whether the browser let it. */
async function toClipboard(value: string): Promise<boolean> {
	try {
		// There is none at an address without https.
		await navigator.clipboard.writeText(value);
		return true;
	} catch {
		return false;
	}
}
