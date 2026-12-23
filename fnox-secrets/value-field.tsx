// The field a value is typed or pasted in, for the list's form and an agent's card alike: dots unless the person asks
// to see it, several lines allowed, and nothing for the browser to remember, correct or send off for spelling.

import { Checkbox, Field, SelectionControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";

export function ValueField({
	value,
	onChange,
	hint,
	disabled = false,
}: {
	readonly value: string;
	readonly onChange: (value: string) => void;
	/** What stands in it while it is empty. */
	readonly hint?: string;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(false);
	return (
		<>
			<Field.Root>
				<Field.Label>{t("value")}</Field.Label>
				<TextArea
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					className={shown ? undefined : styles.masked}
					data-1p-ignore=""
					data-secrets-value=""
					disabled={disabled}
					monospace
					onValueChange={onChange}
					placeholder={hint}
					rows={2}
					spellCheck={false}
					value={value}
				/>
			</Field.Root>
			<SelectionControlAndLabel
				control={
					<Checkbox.Root
						checked={shown}
						data-secrets-value-show=""
						onCheckedChange={(on: boolean) => setShown(on)}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{t("valueShow")}
			</SelectionControlAndLabel>
		</>
	);
}
