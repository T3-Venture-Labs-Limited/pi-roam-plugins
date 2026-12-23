// What other plugins' pages may show of the secrets: the form for one named secret, as a component token. Its
// implementation comes with this plugin's page (`Components`), and it saves as the list's form does: through the owner's
// object, over an existing value only after a yes. The value never reaches the plugin that shows the form.

import { plugin } from "@earendil-works/pi-roam/v1/web";

const secretsWeb = plugin("superdao.secrets");

export type SecretEditorProps = {
	/** The secret's name, shown and fixed. */
	readonly name: string;
	/** What a new one is for, until the owner writes something else. */
	readonly about: string;
	/** Saved. */
	readonly onDone: () => void;
	readonly onCancel: () => void;
};

/** The form that saves one named secret; for anyone but the owner, a line saying that only the owner can. */
export const SecretEditor = secretsWeb.component<SecretEditorProps>("secret-editor");
