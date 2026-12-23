// An automation's webhook on its page: the address to call, its secret (made or replaced here, shown that one time) and
// a call to try from a terminal.

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	ErrorLine,
	RowList,
	RowNote,
	useAction,
	useMessages,
	usePublicHref,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import type { WebhookAuth } from "./contract.ts";
import { curlExample } from "./curl.ts";
import { Section } from "./fields.tsx";
import { messages } from "./messages.ts";

/** Makes a new secret and answers it (`AutomationKind.newSecret`). */
export type NewSecret = (args: Record<never, never>, ctx: Context) => Promise<{ secret: string }>;

/** The card of a webhook at `path`; `newSecret` for those who may make its secret. */
export function WebhookCard({
	path,
	auth,
	events,
	hint,
	newSecret,
}: {
	readonly path: string;
	readonly auth: WebhookAuth;
	readonly events: readonly string[];
	readonly hint: string;
	readonly newSecret: NewSecret | undefined;
}) {
	const { t } = useMessages(messages);
	const publicHref = usePublicHref();
	// Until the Pi's public address is known, the one this page has.
	const url = publicHref?.(path) ?? new URL(path, globalThis.location.origin).href;
	const action = useAction();
	// Only ever here, until the page is left: the server keeps it sealed and never answers it again.
	const [secret, setSecret] = useState<string>();
	const make = async (ctx: Context) => {
		if (newSecret !== undefined) setSecret((await newSecret({}, ctx)).secret);
	};
	const button = (
		<Button data-automation-secret-make="" hierarchy="secondary" pending={action.pending}>
			{t(hint === "" ? "secretMake" : "secretNew")}
		</Button>
	);
	return (
		<Section title={t("webhook")}>
			<CodeSnippet actions={<CopyButton aria-label={t("copy")} value={url} />} data-automation-url="" variant="line">
				{url}
			</CodeSnippet>
			{auth === "none" ? null : (
				<RowList>
					<ValueRow
						label={t("secret")}
						{...(newSecret === undefined
							? { value: hint === "" ? t("secretNone") : hint }
							: {
									description: hint === "" ? t("secretNone") : hint,
									control:
										hint === "" ? (
											<Button
												data-automation-secret-make=""
												hierarchy="primary"
												onClick={() => void action.run(make)}
												pending={action.pending}
											>
												{t("secretMake")}
											</Button>
										) : (
											<ConfirmPopover
												act={t("secretNew")}
												onConfirm={make}
												text={t("secretNewText")}
												title={t("secretNew")}
												trigger={button}
											/>
										),
								})}
					/>
				</RowList>
			)}
			{secret === undefined ? null : (
				<>
					<CodeSnippet
						actions={<CopyButton aria-label={t("copy")} value={secret} />}
						className={styles.once}
						data-automation-secret=""
						variant="line"
					>
						{secret}
					</CodeSnippet>
					<RowNote>{t("secretOnce")}</RowNote>
				</>
			)}
			<ErrorLine text={action.error} />
			<details className={styles.variables}>
				<summary>{t("tryIt")}</summary>
				{auth === "none" ? null : <p className={styles.quiet}>{t("tryItNote")}</p>}
				<CodeSnippet
					actions={<CopyButton aria-label={t("copy")} value={curlExample(url, auth, events)} />}
					data-automation-curl=""
				>
					{curlExample(url, auth, events)}
				</CodeSnippet>
			</details>
		</Section>
	);
}
