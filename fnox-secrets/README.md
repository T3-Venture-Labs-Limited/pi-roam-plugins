# Secrets

Give your agents API keys without pasting them into a chat. Keys are encrypted by fnox. An agent asks with a card, then uses the key without seeing it.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.14 or newer" src="https://img.shields.io/badge/Node-26.14%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Needs fnox" src="https://img.shields.io/badge/needs-fnox-FFB547?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#safety-and-limits">Safety</a> ·
  <a href="#for-other-plugins">For plugin makers</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/fnox-secrets.mp4"><img src="../docs/media/fnox-secrets.gif" alt="Secrets: an agent asks for a key with a card, the value is saved and used in a command" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/fnox-secrets.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Ask with a card</h3>
The agent says which key and why, in the chat and in your Inbox. You paste the value and press Save, or Decline.
</td>
<td width="33%" valign="top">
<h3>Used, never shown</h3>
Commands get the key from fnox, and its exact value shows as <code>[REDACTED]</code> in their output.
</td>
<td width="33%" valign="top">
<h3>One list</h3>
Add, show, copy, change and delete from the sidebar. Only the owner of the Pi can.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>No second copy</h3>
The secrets stay in fnox, encrypted, in its profile <code>pi-roam</code>. The terminal sees the same ones.
</td>
<td width="33%" valign="top">
<h3>Careful writes</h3>
A save changes a private copy of the config, checks it, then swaps it in.
</td>
<td width="33%" valign="top">
<h3>Shared with plugins</h3>
Studio and others can use a key from here instead of storing their own.
</td>
</tr>
</table>

<p align="center"><img src="../docs/media/fnox-secrets.png" alt="The Secrets list" width="100%"></p>

## Install

You need `fnox` on the server's `PATH` and a global fnox config whose default provider encrypts the value into the config, such as `age` (`fnox init --global` makes the config).

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins/fnox-secrets
npm install --ignore-scripts
pi-roam plugin install "$PWD"
```

Needs Pi Roam 1.10+ and Node 26.14+. The plugin calls no outside service.

## Use it

Open **Secrets** in the sidebar of the coding app, or in Settings under This Pi.

| Button | What it does |
| --- | --- |
| **Show** | Shows one value for 30 seconds. |
| **Copy** | Puts the value on the clipboard without showing it. |
| **Change** | Changes the value, what it is for, or both. The name can't be changed. |
| **Delete** | Deletes after you confirm. |
| **Add secret** | A name such as `REPLICATE_API_TOKEN`, the value, and a line saying what it is for. |

In a chat, ask in ordinary words:

- "Which API keys do I have?" The agent lists names and descriptions.
- "Call the Replicate API and show my account." If the key is missing, the card appears; if it is there, the agent runs the command with it.

## Safety and limits

It never shows the list, a value or a change to anyone but the Pi's owner; never puts a value into the chat, the model's input, or Pi's data and logs; never gives agents a way to change or delete a secret; never saves one unencrypted or overwrites one without a yes.

| Know this | |
| --- | --- |
| **It prevents accidents, it is not a lock** | Agents run with your rights: one that ignores its instructions could ask fnox itself, for any profile. |
| Other plugins | Every plugin installed on the server can read values by name. |
| Hiding | Works on the exact value in ordinary shell output. An encoded value, one line of a longer key, a value under three characters, and terminal windows can still show it. |
| Shared chats | Whoever can write in a chat can have its agent use your secrets. Switch the tools off in places you share. |
| One list | For the whole Pi, not per project or chat, and on the machine Pi runs on. |
| Writing | Two terminals saving with fnox at the same moment can lose a secret. That is fnox's own way of writing. |
| Keyring | fnox needs it unlocked to open values. When locked, the list still shows. |

## For other plugins

A plugin that needs keys can keep them here instead of storing its own. It names `superdao.secrets` under `requires` in its `plugin.json`.

- Its server code reads which names exist and one value by name (`PluginSecrets` in `contract.server.ts`), and is told when something was
  saved or deleted through Pi. It can't add, change or delete.
- Its page can show this plugin's form for one named secret (`SecretEditor` in `contract.web.ts`). The name is fixed, saving works as in
  the list, and the value never reaches the other plugin's page.

Studio does this: see `studio/server.ts` and `studio/settings.tsx`. Studio keeps a copy of this contract: after changing `contract*.ts`,
`names.ts` or `plugin.ts`, run `npm run secrets` in `studio/`.

## Reference

<details>
<summary><b>The same secrets in a terminal</b></summary>
<br>

The same secrets, through fnox itself:

```sh
fnox -P pi-roam --no-defaults list            # names and what they are for
fnox -P pi-roam set -g DEMO_KEY               # add or change one: asks for the value
fnox -P pi-roam --no-defaults get DEMO_KEY    # see one
fnox -P pi-roam remove -g DEMO_KEY            # delete one
```

Without `-g`, fnox writes to a `fnox.toml` in the current folder, and Pi doesn't see it.

</details>

<details>
<summary><b>The request card, and the rules for names and values</b></summary>
<br>

The agent puts up a card, in the chat and in your Inbox. It says which secret, why, and, when the agent gave an https address, has a link
to the page where you get it (shown by its host name). You paste the value and press Save, or press Decline. The agent is told which you
did, never the value.

- A new secret gets the agent's reason as its description.
- When the agent asks for a new value because the old one stopped working, the card says that saving replaces the current one.
- If somebody added the same name in the meantime, nothing is overwritten until you choose Replace, or "Keep it and tell the agent".
- If saving worked but telling the agent failed, the card offers "Tell the agent" without asking for the value again.

A name is letters, digits and underscores and doesn't start with a digit, such as `REPLICATE_API_TOKEN` (at most 200 characters). A value
can have several lines, such as a private key (at most 65,536 characters); spaces and line breaks at its very start and end are removed.
The description is at most 500 characters.

</details>

<details>
<summary><b>Agent tools</b></summary>
<br>

For secrets:

| Tool | What it does |
| --- | --- |
| `superdao__secrets__tools__list` | Names and descriptions of the secrets, never a value, plus the command to use one. |
| `superdao__secrets__tools__request` | Asks the owner for one secret with a card (`name`, `why`, optional `url`, `replace`). A name that already has a value isn't asked for again unless `replace` is true. |

For the on/off switches of those two ("Secrets for agents"):

| Tool | What it does |
| --- | --- |
| `superdao__secrets__tools__make` | Makes a set of switches for the session or a place. |
| `superdao__secrets__tools__config` | Reads which switches are off. |
| `superdao__secrets__tools__switch` | Turns one switch (`list`, `request` or `manage`) on or off. `manage` covers these three switch tools. |

An agent can't read, change or delete a value through any of these. To use a secret it runs an ordinary command that gets the value from
fnox. The `list` tool hands it this form, with the path of your fnox config filled in:

```sh
fnox -c '<path to config.toml>' -P pi-roam --no-defaults --if-missing error exec --redact --only NAME -- \
  sh -c 'curl -sS -H "Authorization: Bearer $NAME" https://api.example.com/me'
```

Only the named secrets go to that command (several: `--only A,B`), and their exact values show as `[REDACTED]` in its output.

</details>

<details>
<summary><b>How it works and where data is kept</b></summary>
<br>

1. The list is read straight from fnox's global config file. Only names and descriptions go to the page.
2. Show and Copy ask `fnox get` for that one value.
3. A save, a change of description or a delete never lets fnox write your real config. The plugin copies the config to a private folder,
   has fnox change the copy, checks that only this one secret differs and that a new value is encrypted, and then puts the copy in place in
   one step. If the real file changed in the meantime it starts again (three tries). Changes made through Pi wait for each other.
4. An agent's request becomes a card for the owner. The value goes from the card's field to the server and nowhere else; the request and
   its answer, which Pi stores, have no place for it.

```mermaid
flowchart LR
  A[Agent asks for a secret] --> C[Card for the owner]
  C -->|owner saves| S[Plugin changes a copy, checks it, swaps it in]
  S --> F[(fnox config, encrypted)]
  A2[Agent's command] -->|fnox exec --redact| F
```

fnox is run without a shell, gets a value only on its input, runs in an empty folder so that no project's `fnox.toml` is picked up, and is
stopped after 20 seconds. When something goes wrong (no fnox, no config, locked keyring, a value it can't decrypt, nothing saved), the page
says so in plain words; fnox's own error text is not passed on.

### Main files

| File | What it does |
| --- | --- |
| `plugin.json`, `plugin.ts` | The plugin's name, `superdao.secrets`, and version. |
| `contract.ts`, `own.ts` | The agents' switches and request card; the owner's and the agents' ways into the server. |
| `contract.server.ts`, `contract.web.ts` | What other plugins may use. |
| `server.ts` | Serves the owner, the agents and other plugins, and decides who is let in. |
| `worker.ts`, `tools.ts` | The agents' tools. |
| `fnox-store.ts` | Reads, saves and deletes secrets. |
| `fnox-config.ts` | Finds and reads fnox's config and judges whether a changed copy is right. |
| `fnox-run.ts` | Runs the `fnox` program. |
| `web.tsx`, `secrets-list.tsx` | The sidebar button, the Settings row and the list. |
| `secret-form.tsx`, `value-field.tsx`, `request-form.tsx`, `secret-editor.tsx` | The add and change form, the value field, the agent's card, the form for other plugins. |
| `messages.ts`, `trouble.ts`, `names.ts` | The texts people read, the error messages, the rules for names and lengths. |

### Where data is kept

- The secrets: fnox's global config, `~/.config/fnox/config.toml`, under the profile `pi-roam`. If that file is a link (for example into a
  dotfiles folder), the link stays and the file behind it changes.
- Short-lived private copies of the config (values still encrypted): `plugin-data/superdao.secrets/` in the Pi's data folder, and one
  temporary file beside the real config during a save. They are deleted afterwards; leftovers in `plugin-data/` are cleared at start.
- In Pi's own data: the switches, and each request card (name, reason, link, whether it replaces). No values.

The plugin calls no outside service. It only runs `fnox` on the machine Pi runs on.

</details>

<details>
<summary><b>Settings and environment variables</b></summary>
<br>

- **Switches:** "Secrets for agents" in a place's Settings turns listing and asking off for that place.
- **Where the config is:** `FNOX_CONFIG_DIR`, otherwise `XDG_CONFIG_HOME` (or `~/.config`, found through `HOME`) plus `fnox/config.toml`,
  the same rules fnox follows.
- **Ignored when the plugin runs fnox:** `FNOX_PROFILE`, `FNOX_SHELL`, `FNOX_IF_MISSING`, `FNOX_NO_DEFAULTS`, `FNOX_DAEMON`,
  `FNOX_EXEC_REDACT`, `FNOX_PROXY` and `__FNOX_…`, so they can't send it to another profile or config.
- **Keys:** the plugin needs none of its own.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once at the root of the repository (it also copies the installed Pi Roam), and `npm install --ignore-scripts` in this
folder. Then:

```sh
cd fnox-secrets
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format      # tidy the code
npm run check       # types, lint and the plugin check
npm test            # store, server and agent tests
npm run test:page   # page tests
```

The tests need `fnox` and `age-keygen`. They run the real fnox on a throwaway config with made-up values, and search the test Pi's files to
make sure no value was written there. The folder isn't called `secrets/` because Pi Roam has a plugin folder of that name.

</details>

---

[Changelog](CHANGELOG.md) · MIT
