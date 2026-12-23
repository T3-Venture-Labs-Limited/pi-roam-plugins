// An agent's card for a secret, in the conversation and the Inbox alike. The value goes from the field to the owner's
// object and nowhere else: it isn't the request's draft or answer, which are kept. Saved first, answered then; when only
// the answer fails, only the answer is tried again.

import { Button, ButtonLink, Form, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	type RequestFormProps,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { SecretRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { DESCRIPTION_MAX } from "./names.ts";
import { OwnSecrets } from "./own.ts";
import { ValueField } from "./value-field.tsx";

type Props = RequestFormProps<Static<typeof SecretRequest.input>, Static<typeof SecretRequest.answer>>;

const NO_READ = [] as const;

/** The request's line in the card, the Inbox row and the sheet. */
export function SecretRequestLine({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return input.replaces ? t("requestReplace", input.name) : t("requestAdd", input.name);
}

export function SecretRequestForm(form: Props) {
	const { t } = useMessages(messages);
	const answering = form.canAnswer || form.refreshing;
	const hold = useHeld(OwnSecrets, answering ? {} : undefined, NO_READ);
	if (form.status === "resolved") return <Text data-secrets-done="">{t("requestDone", form.input.name)}</Text>;
	// Nothing to type for anyone who can't answer, nor once it is settled; a reread keeps what was typed, hidden.
	if (!answering || hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <ErrorLine text={hold.kind === "failed" ? hold.error : t("requestOwner")} />;
	return (
		<div data-secrets-request={form.input.name} hidden={form.refreshing} inert={form.refreshing || form.pending}>
			<Fill form={form} held={hold.held} />
		</div>
	);
}

/** Where the request stands on this page: typing, asked about a value there already is, or saved and not yet told. */
type Step = "type" | "exists" | "saved";

function Fill({ form, held }: { readonly form: Props; readonly held: Held<typeof OwnSecrets, typeof NO_READ> }) {
	const { t } = useMessages(messages);
	const { name, replaces, url } = form.input;
	const action = useAction(held);
	const [value, setValue] = useState("");
	const [step, setStep] = useState<Step>("type");
	const get = linkOf(url);
	const busy = action.pending || form.pending;

	const save = async (replace: boolean) => {
		if (value.trim() === "" || !form.canAnswer) return;
		const done = await action.run(async (ctx) => {
			// What the agent wants it for says what it is for, unless the secret says so already.
			const kept = (await held.plain.list({}, ctx)).find((secret) => secret.name === name)?.description;
			const description = kept || form.why.trim().slice(0, DESCRIPTION_MAX);
			return held.plain.save({ name, value, description, replace }, ctx);
		});
		if (done.kind !== "done") return;
		if (done.value === "exists") return setStep("exists");
		setValue("");
		setStep("saved");
		await form.answer({});
	};
	return (
		<Form aria-label={t("requestAdd", name)} onFormSubmit={() => void save(replaces)}>
			<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
				{get === undefined || step === "saved" ? null : (
					<Stack align="start">
						<ButtonLink
							data-secrets-get=""
							hierarchy="tertiary"
							href={get.href}
							rel="noreferrer noopener"
							target="_blank"
						>
							{t("requestGet", get.host)}
						</ButtonLink>
					</Stack>
				)}
				{step === "saved" ? (
					<Text data-secrets-saved="">{t("requestSaved", name)}</Text>
				) : (
					<ValueField
						onChange={(next) => {
							setValue(next);
							setStep("type");
						}}
						value={value}
					/>
				)}
				{step === "exists" ? <Text data-secrets-exists="">{t("exists", name)}</Text> : null}
				<ErrorLine text={action.error} />
				<Stack align="end">
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						{step === "saved" ? null : (
							<Button disabled={busy} hierarchy="tertiary" onClick={() => void form.decline()}>
								{t("requestDecline")}
							</Button>
						)}
						{step === "type" ? (
							<Button data-secrets-save="" disabled={value.trim() === ""} pending={busy} type="submit">
								{t("save")}
							</Button>
						) : step === "saved" ? (
							<Button data-secrets-tell="" onClick={() => void form.answer({})} pending={busy}>
								{t("requestTell")}
							</Button>
						) : (
							<>
								<Button
									data-secrets-keep=""
									disabled={busy}
									hierarchy="secondary"
									onClick={() => void form.answer({})}
								>
									{t("keepAndTell")}
								</Button>
								<Button data-secrets-replace="" onClick={() => void save(true)} pending={busy}>
									{t("replace")}
								</Button>
							</>
						)}
					</Stack>
				</Stack>
			</Stack>
		</Form>
	);
}

/** The address an agent gave, when it may be a link: `https` alone, shown by its whole host name. */
function linkOf(url: string | undefined): { readonly href: string; readonly host: string } | undefined {
	if (url === undefined || !URL.canParse(url)) return undefined;
	const { protocol, host, href, username, password } = new URL(url);
	return protocol === "https:" && username === "" && password === "" ? { href, host } : undefined;
}
