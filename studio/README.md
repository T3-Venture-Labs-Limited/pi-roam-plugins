# Studio

Pictures, video and speech inside Pi Roam, on the plans you already pay for. Make them on the page or ask an agent in a chat. Everything lands in one gallery, with its prompt, model and cost.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-5EEAD4?style=flat-square">
  <img alt="Needs the Secrets plugin" src="https://img.shields.io/badge/needs-Secrets%20plugin-FFB547?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#set-it-up">Set it up</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#cost-and-access">Cost and access</a> ·
  <a href="#limits-and-safety">Limits</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/studio.mp4"><img src="../docs/media/studio.gif" alt="Studio: a prompt becomes images, one is sent to video, and the gallery collects them" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/studio.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Your subscriptions</h3>
Sign in with Grok (SuperGrok or X Premium) or ChatGPT once, and use what the plan includes.
</td>
<td width="33%" valign="top">
<h3>Or your own keys</h3>
OpenRouter, Replicate, Google Gemini, OpenAI, xAI, an OpenAI-compatible service, or ComfyUI on your own machine.
</td>
<td width="33%" valign="top">
<h3>Seven pages</h3>
Image, Video, Edit, Enhance, Restyle, Voice and Gallery, with 30 ready-made styles.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>From a chat</h3>
"Make a six second video from this photo." The result shows in the chat and its file is saved in the chat's folder.
</td>
<td width="33%" valign="top">
<h3>One gallery</h3>
Search, favourite, tag, group, rate, see what was made from what, download as a ZIP, and see your spending.
</td>
<td width="33%" valign="top">
<h3>Cost in view</h3>
The expected cost shows before you send. A job never moves from a subscription to a paid key.
</td>
</tr>
</table>

It is [ohmydsh](https://github.com/T3-Venture-Labs-Limited/ohmydsh)'s Studio brought to Pi Roam as a plugin.

<p align="center"><img src="../docs/media/studio.png" alt="The Studio page" width="100%"></p>

## Install

Install [Secrets](../fnox-secrets/README.md) first. Pi Roam does not run `npm` in a plugin's folder, so install Studio's packages yourself:

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins/studio
npm install --ignore-scripts
pi-roam plugin install "$PWD"
```

Needs Pi Roam 1.10+ and Node 26.15.1+. Optional: `ffmpeg` and `ffprobe` for video preview pictures and lengths, HyperFrames for video editing.

## Set it up

Open **Studio** from the sidebar, then its settings at the top right (Admins only).

| You have | Do this | Studio can |
| --- | --- | --- |
| Grok (SuperGrok or X Premium) | Sign in once | make and edit pictures; make, change and lengthen video; read text aloud |
| ChatGPT Plus or higher | Sign in once | make and edit pictures |
| ChatGPT Free | | nothing (the settings say so) |
| A service with a key | Add the key | whatever that service offers; it bills you (ComfyUI runs on your machine) |

If ohmydsh's Studio is on the same machine, **Import from ohmydsh** copies its library. The original is only read.

## Use it

| Page | What you do there |
| --- | --- |
| **Image** | describe a picture and press Generate |
| **Video** | describe a shot, or start from a first (and last) frame |
| **Edit** | change a picture by describing it, repaint a painted area, or grow the canvas |
| **Enhance** | make a picture or video larger and sharper, with before and after |
| **Restyle** | give a video a new look, with before and after |
| **Voice** | type a text, pick a voice, get a recording |
| **Gallery** | find, organise, import and download everything |

Studio is a page beside the sidebar and a pane beside a chat. What you make beside a chat is filed under that chat. Running and finished jobs are in the Jobs menu, where you can cancel or retry them.

In a chat, ask for what you want:

- "Make me a square picture of a lighthouse at dawn."
- "Edit the picture I just sent: make the sky orange."
- "Make a six second video from `photos/beach.jpg`."
- "Read this paragraph aloud."
- "Find last week's logo pictures and save the best one here."

Files go to a folder called `studio` inside the chat's folder. A video, or anything slow, goes on in the background and the chat gets a message when it is done. Pictures that agents make with other tools are collected into the gallery too (a switch turns that off).

## Cost and access

- What a subscription includes has no price; it uses your plan's allowance. With no model named, Studio picks an included one first (unless you set a paid "Provider to try first").
- A job never moves from a subscription to a paid key. When the allowance is used up, the job waits and says so.
- Some things no subscription here can do, such as repainting a marked area or enlarging. With a key for a service that can, a request without a named model uses it and states the estimate. Agents are told to ask first; that is an instruction, not a block.
- A retry is a new paid call.
- Only Editors of the Pi, and people given a role on Studio, can open it. An agent can use Studio only on behalf of someone who may. Settings and keys are for Admins.

## Limits and safety

| | |
| --- | --- |
| File from or into a chat's folder | 200 MB |
| Upload | 512 MB |
| ZIP | 500 items, 4 GB |
| Prompt / text to speak | 8,000 / 60,000 characters |
| Clip for Grok to change | 48 MB |
| Jobs at once | 3 per service |
| A job gives up after | 10 minutes (pictures, speech), 45 minutes (video) |
| Deleted items | restorable for 30 days |

Studio never stores a key or sign-in token, never sends a subscription's token anywhere but to that company, never saves a file outside the chat's own folder, never resends a request that may already have been billed, and never changes ohmydsh's library.

Your prompts, and the pictures and clips a job uses, are sent to the service that does the job. The ChatGPT connection uses the address OpenAI's Codex tool uses; it is not a documented interface and may stop working.

## Reference

<details>
<summary><b>Agent tools</b></summary>
<br>

| Tool | What it does |
| --- | --- |
| `superdao__studio__studio__make` | generate, edit, repaint, grow the canvas, enlarge, animate, restyle, extend a video, or speak a text; up to 10 prompts in one call |
| `superdao__studio__studio__models` | list the models that can be used now, with what they can do and estimated prices; or list the styles |
| `superdao__studio__studio__job` | check, wait for, cancel or retry a job; save the files of a finished one |
| `superdao__studio__studio__gallery` | find earlier work, look at one item, save files into the chat's folder, list what was deleted, say what was spent |
| `superdao__studio__studio__organise` | bring files in; favourite, rate, name, add notes, tag, group, delete and restore |

Wherever a tool takes a picture or video, it accepts a gallery id or a file's path. Agents are told to use Studio first for
pictures, video and speech, and to tell you what each job cost.

</details>

<details>
<summary><b>Keyboard shortcuts</b></summary>
<br>

| Where | Keys |
| --- | --- |
| Everywhere | `/` the prompt (in the Gallery: the search), left and right between the pages when one has the focus |
| Prompt | `Enter` makes it, `Shift+Enter` a new line, `Ctrl+V` a picture, `Escape` from its buttons back to the text |
| Recent, versions | arrows, `Home`, `End` |
| A picture in full | left and right, `Escape` |
| Video | `Space` or `K` plays, `M` mutes, `F` fills the screen |
| Edit | `B` brush, `E` eraser, `X` expand, `[` and `]` the brush's size, `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y` |
| Before and after | arrows, with `Shift` ten times as far, `Home`, `End` |
| Gallery | arrows, `Home`, `End`, `Page Up`, `Page Down`, `Enter` opens, `Space` selects (`Shift`: up to here), `Delete`, `Escape` |
| One picture | left and right, `+`, `-` and `0` for its size, `Escape` back |

</details>

<details>
<summary><b>Settings, key names and environment variables</b></summary>
<br>

Settings (Admin only): the two subscriptions; each service's key, and its address or model where it has one; extra Replicate
models; OpenAI-compatible services; ComfyUI address and workflows; provider to try first; save agents' files into the chat's
folder (and the folder's name); collect pictures agents make with other tools; the HyperFrames command; fetch HyperFrames with
`npx`; import from ohmydsh.

Key names in Secrets: `OPENROUTER_API_KEY`, `REPLICATE_API_TOKEN`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, and
`STUDIO_OPENAI_COMPAT_KEY_<SERVICE ID>` for each OpenAI-compatible service.

No key is read from the server's environment. Two environment variables exist for tests and tuning: `STUDIO_TOOL_WAIT_MS` (how
long an agent's call waits for a job before it answers that the job goes on; 90,000 by default) and `STUDIO_SUBSCRIPTIONS_AT`
(a stand-in address for the subscriptions, accepted only on this machine). `STUDIO_ROOT` and `STUDIO_SOCKET` are set by the
plugin itself for its engine.

Service addresses you type must start with `https://`, or `http://` on this machine (the ComfyUI address is not checked). The engine gets no environment variables that look like secrets.

</details>

<details>
<summary><b>How it works, data and outside services</b></summary>
<br>

```mermaid
flowchart LR
  P[Studio page] --> S[Server part: checks who is asking]
  A[Agent in a chat] --> W[Agents' tools] --> S
  S --> E[Engine: a separate process with the library and the jobs]
  E --> X[Grok, ChatGPT, or a service with a key]
  E -. asks for one key or token .-> S
  S -.-> K[Secrets plugin and Pi's sign-ins]
  E --> F[Gallery files and database]
  W --> C[studio folder of the chat]
```

1. The page or an agent asks for something.
2. The server part checks that the person may use Studio and passes the request to the engine.
3. The engine writes the job down before calling any service.
4. It asks the server part for the key or subscription token for this one request. It keeps neither.
5. It calls the service, waits, downloads the result and adds it to the gallery, with its prompt, model, cost and what it was
   made from.
6. The page updates. A chat that asked gets the files saved into its folder, or a message when a slow job ends.

The engine starts when Studio is first used (or with the Pi, once there is a library), is restarted if it crashes, and stops
with the Pi. After a restart it goes on waiting for videos already ordered. A request that was being sent at that moment is
marked as failed and is not sent again, because it may already have been billed.

### Main files

| File or folder | What it does |
| --- | --- |
| `plugin.json` | name, version, and that Studio needs the Secrets plugin |
| `contract.ts` | the settings, who may do what, and the calls between the parts |
| `server.ts` | the server part: settings, keys, the engine, messages to chats |
| `engine-process.ts` | starts, restarts and stops the engine |
| `route.ts` | serves media files, uploads and ZIP downloads to people who may use Studio |
| `worker.ts`, `asker.ts`, `may-use.ts` | the agents' tools and the check of who they work for |
| `session-folder.ts` | reads files from a chat's folder and saves results into it |
| `sign-ins.ts` | gets a subscription's token from Pi |
| `store.ts` | saves the settings |
| `web.tsx`, `studio-view.tsx`, `card.tsx`, `settings.tsx` | the sidebar button, the page and pane, the cards in a chat, the settings |
| `core/src/` | the engine and the page brought over from ohmydsh's Studio; `core/src/v2/providers/` has one connection per service |
| `core/src/kit/` | Pi's own controls under the names the page uses, and the few Pi does not have |
| `engine.generated.mjs` | the engine, built from `core/` into one file |

### Where data is kept

- Gallery: `plugin-data/superdao.studio/` in the Pi's data folder: the database `studio.db`, the files in `assets/`, thumbnails
  in `derived/`, and HyperFrames projects in `hyperframes/`.
- Settings: in the Pi's own store.
- Keys: in the Secrets plugin. Studio stores none.
- Subscription sign-ins: with Pi's other sign-ins.
- What you were typing and how the page was set: in the browser on your device.

### Outside services it calls

| Service | When |
| --- | --- |
| xAI (Grok subscription or xAI key), ChatGPT's own address | making media with them; the Grok voice list |
| OpenRouter | making media; its public model list is read even without a key |
| Replicate, Google Gemini, OpenAI, your OpenAI-compatible services | making media, only with a key; Replicate also gives example prompts |
| ComfyUI | the address you set, normally your own machine |
| npm | only if you let Studio fetch HyperFrames with `npx` |

Your prompts, and the pictures and clips a job uses, are sent to the service that does the job.

The ChatGPT connection uses the address OpenAI's Codex tool uses. It is not a documented interface and may stop working.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

```sh
npm install                      # once, at the root of the repository
cd studio
export PATH=$PWD/../node_modules/.bin:$PATH
npm install --ignore-scripts
npm run build                    # after a change below core/src: rebuilds engine.generated.mjs
npm run format
npm run check                    # types, style, the built engine, the Secrets copy, the plugin
npm test                         # a real server with a fake service; nothing is paid for
npm run test:page                # the sidebar button, old addresses, a person without a role
npm run test:core                # the engine and page tests brought over from the original
npm run secrets                  # renews Studio's copy of the Secrets package after it changed
```

Try changes on a throwaway Pi first (`pi-roam start --dir <folder> --port <port>`), not on your own.

</details>

---

[Changelog](CHANGELOG.md) · Apache-2.0: [licence](LICENSE), [notice](NOTICE), [third-party notices](THIRD_PARTY_NOTICES.md)
