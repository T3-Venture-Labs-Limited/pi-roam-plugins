// The secrets on the page: the list, from the coding app's sidebar and from Settings; an agent's card for a secret; the
// agents' tools' switches; the form other plugins show for one secret; and the texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, Components, componentOf, KeyIcon, PiSettings, requestForm } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SECRETS_SWITCHES, SecretRequest, SecretsToolsKind } from "./contract.ts";
import { SecretEditor } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";
import { SecretRequestForm, SecretRequestLine } from "./request-form.tsx";
import { SecretEditorForm } from "./secret-editor.tsx";
import { SecretsRailButton, SecretsSettingRow } from "./secrets-list.tsx";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "header", part: secretsPlugin.id("open"), order: 8, component: SecretsRailButton },
	]);
	self.contribute(PiSettings, [
		{ slot: "this-pi", part: secretsPlugin.id("list"), order: 20, component: SecretsSettingRow },
	]);
	self.contribute(Components, [componentOf(SecretEditor, SecretEditorForm)]);
	requestForm(self, SecretRequest, SecretRequestForm, {
		title: messages.message("request"),
		icon: KeyIcon,
		description: SecretRequestLine,
		keepDraft: true,
	});
	switchesPage(self, SecretsToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: KeyIcon,
		switches: SECRETS_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			list: { label: messages.message("toolList") },
			request: { label: messages.message("toolRequest") },
		},
	});
	self.contribute(Translations, messages.translations);
});
