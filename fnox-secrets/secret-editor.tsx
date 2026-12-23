// The form for one named secret on another plugin's page (`contract.web.ts`): the list's own form with the name fixed,
// for a new secret or, when there is one of that name, for changing it.

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import type { SecretEditorProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { OwnSecrets, type SecretInfo } from "./own.ts";
import { type HeldSecrets, SecretForm } from "./secret-form.tsx";

const NO_READ = [] as const;

export function SecretEditorForm(props: SecretEditorProps) {
	const { t } = useMessages(messages);
	const me = useMe();
	if (me === undefined) return null;
	if (me.kind !== "person" || !me.owner) return <Text data-secrets-owner-only="">{t("requestOwner")}</Text>;
	return <OwnersEditor {...props} />;
}

function OwnersEditor(props: SecretEditorProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnSecrets, {}, NO_READ);
	if (hold.kind === "ready") return <Editor {...props} held={hold.held} />;
	return hold.kind === "loading" ? (
		<Text>{t("loading")}</Text>
	) : (
		<ErrorLine text={hold.kind === "failed" ? hold.error : t("requestOwner")} />
	);
}

function Editor({
	name,
	about,
	onDone,
	onCancel,
	held,
}: SecretEditorProps & {
	readonly held: HeldSecrets;
}) {
	const { t } = useMessages(messages);
	const reading = useAction(held);
	const { overlap } = reading;
	/** The secret of that name (`null`: none); `undefined` until it is known. */
	const [found, setFound] = useState<SecretInfo | null>();
	const load = useCallback(async () => {
		const read = await overlap((ctx) => held.plain.list({}, ctx));
		if (read.kind === "done") setFound(read.value.find((row) => row.name === name) ?? null);
	}, [held, name, overlap]);
	useEffect(() => void load(), [load]);
	if (found === undefined)
		return reading.error === undefined ? <Text>{t("loading")}</Text> : <ErrorLine text={reading.error} />;
	return (
		<SecretForm
			editing={found ?? undefined}
			fixed={{ name, description: about }}
			held={held}
			onCancel={onCancel}
			onDone={onDone}
		/>
	);
}
