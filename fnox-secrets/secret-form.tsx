// Adding a secret, and changing one: its value, what it is for, or both. The server says when a name has a value
// already; only then, and only after the person says so, is it replaced.

import { Button, Field, Form, InlineCode, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type Held, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { DESCRIPTION_MAX, NAME_MAX, nameAllowed } from "./names.ts";
import type { OwnSecrets, SecretInfo } from "./own.ts";
import { ValueField } from "./value-field.tsx";

/** The owner's object as the forms use it. */
export type HeldSecrets = Held<typeof OwnSecrets, readonly []>;

export function SecretForm({
	held,
	editing,
	fixed,
	onDone,
	onCancel,
}: {
	readonly held: HeldSecrets;
	/** The secret to change; left out: a new one. */
	readonly editing: SecretInfo | undefined;
	/** A new secret's name, not to be changed, and what stands as its purpose at first. */
	readonly fixed?: SecretInfo;
	readonly onDone: () => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [name, setName] = useState(editing?.name ?? fixed?.name ?? "");
	const [value, setValue] = useState("");
	const [description, setDescription] = useState(editing?.description ?? fixed?.description ?? "");
	const [exists, setExists] = useState(false);
	const wrongName = name !== "" && !nameAllowed(name);
	const empty = value.trim() === "";
	const ready = nameAllowed(name) && (editing !== undefined || !empty);

	const save = async (replace: boolean) => {
		if (!ready) return;
		const about = description.trim();
		const done = await action.run(async (ctx) => {
			if (empty) {
				await held.plain.describe({ name, description: about }, ctx);
				return "saved";
			}
			return held.plain.save({ name, value, description: about, replace }, ctx);
		});
		if (done.kind !== "done") return;
		if (done.value === "exists") setExists(true);
		else onDone();
	};
	return (
		<Form
			aria-label={editing === undefined ? t("add") : t("edit", editing.name)}
			onFormSubmit={() => void save(false)}
		>
			<Stack align="stretch" gap="medium">
				{editing === undefined && fixed === undefined ? (
					<Field.Root invalid={wrongName}>
						<Field.Label>{t("name")}</Field.Label>
						<Input
							autoCapitalize="off"
							autoComplete="off"
							autoCorrect="off"
							data-secrets-name=""
							maxLength={NAME_MAX}
							onValueChange={(next: string) => {
								setName(next.trim());
								setExists(false);
							}}
							spellCheck={false}
							value={name}
						/>
						<Field.Description>{wrongName ? t("nameWrong") : t("nameHint")}</Field.Description>
					</Field.Root>
				) : (
					<Text data-secrets-editing="">
						<InlineCode>{name}</InlineCode>
					</Text>
				)}
				<ValueField
					hint={editing === undefined ? undefined : t("valueKeep")}
					onChange={(next) => {
						setValue(next);
						setExists(false);
					}}
					value={value}
				/>
				<Field.Root>
					<Field.Label>{t("description")}</Field.Label>
					<Input
						autoComplete="off"
						data-secrets-description=""
						maxLength={DESCRIPTION_MAX}
						onValueChange={(next: string) => setDescription(next)}
						value={description}
					/>
				</Field.Root>
				<ErrorLine text={action.error} />
				{exists ? <Text data-secrets-exists="">{t("exists", name)}</Text> : null}
				<Stack align="end">
					<Stack align="center" direction="row" gap="small">
						<Button disabled={action.pending} hierarchy="tertiary" onClick={onCancel}>
							{t("cancel")}
						</Button>
						{exists ? (
							<Button data-secrets-replace="" onClick={() => void save(true)} pending={action.pending}>
								{t("replace")}
							</Button>
						) : (
							<Button data-secrets-save="" disabled={!ready} pending={action.pending} type="submit">
								{t("save")}
							</Button>
						)}
					</Stack>
				</Stack>
			</Stack>
		</Form>
	);
}
