<p align="center">
  <img src="docs/media/hero.png" alt="Pi Roam plugins: ten plugins for Pi Roam" width="100%">
</p>

<p align="center">
  <b>Ten plugins that make <a href="https://pi.dev/roam">Pi Roam</a> a place to get daily work done.</b><br>
  A media studio, live UI in answers, scheduled runs, an inbox that drafts your replies, a journal, a memory you can read, and more.
</p>

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="10 plugins" src="https://img.shields.io/badge/plugins-10-9C6CFF?style=flat-square">
  <img alt="License: MIT, Studio Apache-2.0" src="https://img.shields.io/badge/license-MIT%20%C2%B7%20Studio%20Apache--2.0-5EEAD4?style=flat-square">
  <img alt="Status: preview" src="https://img.shields.io/badge/status-preview-FFB547?style=flat-square">
</p>

<p align="center">
  <a href="#see-it-in-action">See it in action</a> ·
  <a href="#the-plugins">The plugins</a> ·
  <a href="#install">Install</a> ·
  <a href="#what-each-one-needs">What each needs</a> ·
  <a href="#updating">Updating</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

[Pi Roam](https://pi.dev/roam) is an experimental agentic operating system by Earendil: your own server on your own machine, where people and agents work together in sessions, in the browser on desktop and phone. It is in alpha, and almost everything beyond its base comes from plugins.

These are ten of them. This is an independent community project, not made or endorsed by Earendil.

## See it in action

<p align="center">
  <a href="docs/media/walkthrough.mp4"><img src="docs/media/walkthrough.gif" alt="A walkthrough of the plugins inside Pi Roam" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model, so every run looks the same. Your own models and data take its place when you use it. <a href="docs/media/walkthrough.mp4">Watch it as a video</a>.</sub></p>

## The plugins

<table>
<tr>
<td width="50%" valign="top">
<a href="studio/"><img src="docs/media/thumb/studio.gif" alt="Studio" width="100%"></a>
<h3><a href="studio/">Studio</a></h3>
Pictures, video and speech, with your Grok or ChatGPT plan or your own keys, all in one gallery.
</td>
<td width="50%" valign="top">
<a href="genui/"><img src="docs/media/thumb/genui.gif" alt="Generative UI" width="100%"></a>
<h3><a href="genui/">Generative UI</a></h3>
Answers with live tables, charts, forms, quizzes and diagrams.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="automations/"><img src="docs/media/thumb/automations.gif" alt="Automations" width="100%"></a>
<h3><a href="automations/">Automations</a></h3>
Runs on a schedule, on a webhook or when a file lands, with a calendar of every run.
</td>
<td width="50%" valign="top">
<a href="needs-you/"><img src="docs/media/thumb/needs-you.gif" alt="Inbox and Content" width="100%"></a>
<h3><a href="needs-you/">Inbox and Content</a></h3>
The people waiting for you with a suggested reply, and post ideas as drafts. Nothing is ever sent.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="journal/"><img src="docs/media/thumb/journal.gif" alt="Journal" width="100%"></a>
<h3><a href="journal/">Journal</a></h3>
A guided morning and evening journal that writes into your Obsidian daily notes.
</td>
<td width="50%" valign="top">
<a href="vault-memory/"><img src="docs/media/thumb/vault-memory.gif" alt="Memory in your vault" width="100%"></a>
<h3><a href="vault-memory/">Memory in your vault</a></h3>
What agents should know about you, as Markdown notes you can read and fix. Say "remember that" in any chat.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="langfuse/"><img src="docs/media/thumb/langfuse.gif" alt="Langfuse" width="100%"></a>
<h3><a href="langfuse/">Langfuse</a></h3>
Every run in your own Langfuse, cost under each answer, and how well your agents work.
</td>
<td width="50%" valign="top">
<a href="openspec-view/"><img src="docs/media/thumb/openspec-view.gif" alt="OpenSpec" width="100%"></a>
<h3><a href="openspec-view/">OpenSpec</a></h3>
Your project's plan and task progress beside the chat.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="fnox-secrets/"><img src="docs/media/thumb/fnox-secrets.gif" alt="Secrets" width="100%"></a>
<h3><a href="fnox-secrets/">Secrets</a></h3>
Agents ask for an API key with a card, and use it without seeing it.
</td>
<td width="50%" valign="top">
<a href="omarchy-theme/"><img src="docs/media/thumb/omarchy-theme.gif" alt="Omarchy theme" width="100%"></a>
<h3><a href="omarchy-theme/">Omarchy theme</a></h3>
Pi Roam follows your Omarchy desktop's colours, live.
</td>
</tr>
</table>

## Install

You need [Pi Roam](https://pi.dev/roam) 1.10 or newer, Node 26.15.1 or newer and `git`.

```sh
curl -fsSL https://raw.githubusercontent.com/T3-Venture-Labs-Limited/pi-roam-plugins/main/install.sh | sh
```

Prefer to look before you run? Read [`install.sh`](install.sh) first.

### One plugin at a time

```sh
git clone --depth 1 https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins
pi-roam plugin install ./genui
```

Four plugins have packages of their own, and Pi Roam does not install packages for a plugin folder. Run `npm install --ignore-scripts` in the folder first:

```sh
(cd fnox-secrets && npm install --ignore-scripts) && pi-roam plugin install ./fnox-secrets
(cd studio && npm install --ignore-scripts) && pi-roam plugin install ./studio          # needs Secrets
(cd automations && npm install --ignore-scripts) && pi-roam plugin install ./automations
(cd langfuse && npm install --ignore-scripts) && pi-roam plugin install ./langfuse
```

Pi Roam runs a plugin from its folder, so keep the clone where it is.

### Make it yours

Inbox and Content, Journal, Memory in your vault and Langfuse read your own accounts, notes or services. Each has a `profile.ts` in its folder with placeholder values: **edit it before you install that plugin**. Their READMEs say what goes in it.

## What each one needs

| Plugin | Beyond Pi Roam | `npm install` first | Edit `profile.ts` |
| --- | --- | :---: | :---: |
| [Studio](studio/) | The Secrets plugin, and a Grok or ChatGPT plan or a key (OpenRouter, Replicate, Gemini, OpenAI, xAI), or ComfyUI. Optional: `ffmpeg`, HyperFrames | yes | |
| [Generative UI](genui/) | Nothing | | |
| [Automations](automations/) | Nothing. `notify-send` or `osascript` for desktop notifications | yes | |
| [Inbox and Content](needs-you/) | Gmail, Todoist, Typefully and Slack through `composio`, Beeper Desktop, `parallel-cli`, `treg`, a headless Chromium | | yes |
| [Journal](journal/) | An Obsidian vault folder. Optional: a model for the guide, `notify-send` | | yes |
| [Memory in your vault](vault-memory/) | An Obsidian vault folder, `fnox` and an OpenRouter key | | yes |
| [Langfuse](langfuse/) | Your own Langfuse, `fnox` for its keys, an OpenRouter key for the judge; Automations for the weekly report | yes | yes |
| [OpenSpec](openspec-view/) | The `openspec` command, and `git` for worktrees | | |
| [Secrets](fnox-secrets/) | `fnox` with an encrypting provider such as `age` | yes | |
| [Omarchy theme](omarchy-theme/) | Omarchy on the machine Pi runs on | | |

Some of these services cost money (model calls, image and video generation, paid APIs). Each plugin's README says when it calls one.

## Updating

```sh
cd pi-roam-plugins
git pull
pi-roam apply
```

If a plugin's `package.json` changed, run `npm install --ignore-scripts` in its folder before `pi-roam apply`. Your own `profile.ts` edits are local changes: if `git pull` stops on one, run `git stash`, `git pull`, `git stash pop`. Each plugin's `CHANGELOG.md` says what changed.

## Credits and licences

The code is [MIT](LICENSE), except Studio, which is [Apache-2.0](studio/LICENSE). Parts come from other projects under their own licences; see the `NOTICE`, `LICENSE` and `licenses/` files in each folder.

| Built on | Used in |
| --- | --- |
| [ohmydsh](https://github.com/T3-Venture-Labs-Limited/ohmydsh) | Studio, Automations, Generative UI, Omarchy theme |
| [dsh-genui](https://github.com/omdsh-dev/dsh-genui) | Generative UI |
| [dsh-image-gen](https://github.com/shanliuling/dsh-image-gen) | Studio |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) packages | Automations, Studio |

## Contributing

Issues and pull requests are welcome. This repository is published from a private one, so an accepted change may be applied there and appear here with the next update.

```sh
npm install                      # at the root: shared tools and a copy of your installed Pi Roam
cd <plugin>
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format && npm run check && npm test
```

Try a change on a throwaway Pi first (`pi-roam start --dir <folder> --port <port>`), not on your own. Pi Roam's guide to writing plugins comes with it, in `docs/writing-plugins.md`.
