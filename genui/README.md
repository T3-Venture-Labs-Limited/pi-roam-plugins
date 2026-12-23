# Generative UI

Agents answer with live tables, charts, forms and diagrams, not walls of text. 62 components, drawn inside the answer while it is being written.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="62 components" src="https://img.shields.io/badge/components-62-9C6CFF?style=flat-square">
  <img alt="No packages or keys" src="https://img.shields.io/badge/setup-none-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#components">Components</a> ·
  <a href="#limits-and-safety">Limits</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/genui.mp4"><img src="../docs/media/genui.gif" alt="Generative UI: an answer drawn as a sortable table, a chart and buttons to choose from" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/genui.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Read it at a glance</h3>
Sortable tables, charts, timelines, diffs, file trees, maps, Mermaid diagrams and 3D scenes.
</td>
<td width="33%" valign="top">
<h3>Answer by pressing</h3>
A button or form goes back to the agent as your message. Quizzes and sliders work in the page.
</td>
<td width="33%" valign="top">
<h3>A panel beside the chat</h3>
The agent can keep a dashboard up to date next to the conversation.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>Nothing to set up</h3>
No keys, no packages, no build. The agent decides when a component helps.
</td>
<td width="33%" valign="top">
<h3>Take it with you</h3>
Save a finished block as an HTML page that works offline, or as JSON.
</td>
<td width="33%" valign="top">
<h3>Offline by design</h3>
No picture, video or map tile loads from another site.
</td>
</tr>
</table>

It is [ohmydsh](https://github.com/T3-Venture-Labs-Limited/ohmydsh)'s GenUI brought to Pi Roam, built on [dsh-genui](https://github.com/omdsh-dev/dsh-genui).

<p align="center"><img src="../docs/media/genui.png" alt="Components drawn inside an answer" width="100%"></p>

## Install

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
pi-roam plugin install "$PWD/pi-roam-plugins/genui"
```

Needs Pi Roam 1.10+ and Node 26.15.1+. No `npm install` and no build: there are no runtime packages and the built files are committed.

## Use it

Ask in a chat:

- "Compare these three hosting plans."
- "Give me the options and let me pick one."
- "Make a quiz about this document."
- "Keep a dashboard of the test results in the panel while you work."

Short answers stay plain text. Ask for plain text if you want none. Components reach agents that have code mode (scripts) and the guide tool.

A block is a code block with the language `dsh-ui` and a JSON object as its body. This one draws a warning box:

```json
{"items":[{"type":"callout","tone":"warning","title":"Before you deploy","content":"The certificate ends on Friday."}]}
```

A code block with the language `svg` is drawn too, with a tab to see its source. What you filled in, sorted or opened stays with the block on this device.

The panel is under **+** then **Panel**. While it is empty, "See every component" draws an example of each.

## Components

| Family | Components |
| --- | --- |
| Layout | text, row, col, grid, card, carousel, divider, spacer, arrow, hero |
| Display | stat, badge, progress, list, table, keyvalue, avatar, image, image-group, compare, audio, video, timeline, file-tree, breadcrumb, diff, json, code, callout, steps, icon, blocks |
| Charts | chart, echart, plot, map |
| Interaction | button, choices, input, textarea, editor, select, segmented-control, date-picker, slider, checkbox, switch, radio, submit, tabs, accordion, popover, copy, link |
| Figures | mermaid, diagram, svg, scene3d, quiz, entity-card, x-post, linkedin-post |

## Limits and safety

| | |
| --- | --- |
| One block | 200 components, 8 levels |
| Table | 50 rows, 12 columns |
| List / diagram / SVG | 50 items / 9 nodes / 12,000 characters |
| A long form | cut at 20,000 characters when sent, and says so |

- A press is only a message from the person who pressed. It gives the agent no more permission than typing would.
- Agents are told never to ask for passwords, API keys or codes in a form.
- Media from other sites shows as a link; SVG is shown as an image, so nothing inside it runs.

## Reference

<details>
<summary><b>Agent tools and switches</b></summary>
<br>

A short text in their instructions saying when a component is better than prose, and two tools:

| Tool | What it does |
| --- | --- |
| `superdao__genui__tools__guide` | without a list of components: how to write a block and what there is; with one (up to 20): each one's fields, notes and an example |
| `superdao__genui__tools__validate` | checks a block before it is sent; answers the JSON to send (repaired where it can be) or what is wrong |

The text is only given to agents that have code mode (scripts) and the guide tool, so without either, answers stay plain.

Agents also get `make`, `config` and `switch` (same prefix) to change the two switches below, as far as their role allows.

In Settings, under Generative UI, each tool has a switch, for the whole Pi or for one place. Switching off the guide also stops
the instructions. Blocks already written are still drawn.

</details>

<details>
<summary><b>How it works</b></summary>
<br>

```mermaid
flowchart LR
  A[Agent] -->|reads guide, checks block| T[Two tools]
  A -->|answer with a dsh-ui code block| C[Chat]
  C --> W[Watcher finds the block and hides the code]
  W --> R[Renderer draws it]
  R -->|button or form| A
  R -->|panel block| P[Panel beside the chat]
```

1. The agent reads the guide the first time it writes a block, and writes the block in its answer.
2. The page watches the conversation. Pi Roam has no way for a plugin to take over a code block, so the plugin finds the block,
   hides it and draws in front of it. The code itself is never changed.
3. The drawing code is loaded when a page first shows a block. The large parts (charts, 3D, maps, diagrams, icons) are loaded by
   the first block that needs them.
4. If a block can't be drawn, its code stays visible with a line saying why. With the plugin off, you always see the code.

### Main files

| File or folder | What it does |
| --- | --- |
| `plugin.json` | name and version |
| `contract.ts`, `server.ts` | the two tool switches |
| `worker.ts` | the instructions and the two tools for agents |
| `guide.ts`, `components.ts` | the guide's text: when to use each component, notes and examples |
| `web.tsx` | adds the drawing, the panel and the settings to the page |
| `web/fences.ts`, `web/code-block.ts` | find the blocks in answers. The language is read from React's internal data, with the body as a fallback, so a Pi Roam update can break this; `test/code-block.test.ts` and `test/fences-hold.test.tsx` cover it |
| `web/fences-hold.tsx`, `web/conversation.ts`, `web/act.ts` | draw into the block's place and send presses |
| `web/panel.tsx` | the panel and the gallery of examples |
| `renderer/` | connects the original renderer to Pi Roam |
| `original/` | ohmydsh's GenUI renderer, changed where marked "Pi Roam" |
| `assets/` | the built files the page loads; committed |
| `scripts/build.mjs` | builds `assets/` |

### Where data is kept

Nothing is stored on the server except the two switches. What you do in a block, and the panel, are kept in your browser on
that device (the last 200 blocks and 50 conversations' panels).

### Outside services

None. Pictures, sounds and videos never load by themselves: one from another site shows as a link, and a path to a file in the
session shows as a link that opens it beside the conversation. Maps are blank coordinate maps with the places the agent gave:
no street map and no requests.

The only settings are the two tool switches. It needs no keys and reads no environment variables.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

```sh
npm install                      # once, at the root of the repository
cd genui
export PATH=$PWD/../node_modules/.bin:$PATH
npm install --ignore-scripts
npm run build                    # after a change in renderer/, original/ or components.ts; commit assets/
npm run format
npm run check                    # types, style, that assets/ is up to date, the plugin
npm test                         # the guide and the tools
npm run test:page                # finding, drawing and pressing in the page
npm run test:original            # the original renderer's own tests
```

</details>

---

[Changelog](CHANGELOG.md) · MIT: [licence](LICENSE), [notice](NOTICE). Most of the code is from [dsh-genui](https://github.com/omdsh-dev/dsh-genui), see `original/`.
