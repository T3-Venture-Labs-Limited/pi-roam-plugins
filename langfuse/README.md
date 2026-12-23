# Langfuse

See what every answer took and cost, rate it, and learn how well your agents really work. Sends every run to your own Langfuse, with secrets masked first.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.14 or newer" src="https://img.shields.io/badge/Node-26.14%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Needs your own Langfuse" src="https://img.shields.io/badge/needs-your%20Langfuse-FFB547?style=flat-square">
  <img alt="Judge capped at $1 a week" src="https://img.shields.io/badge/judge-max%20%241%2Fweek-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#what-is-recorded-and-where-it-goes">What is recorded</a> ·
  <a href="#the-weekly-report">Weekly report</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/langfuse.mp4"><img src="../docs/media/langfuse.gif" alt="Langfuse: time and cost under an answer, thumbs, and the week page" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/langfuse.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Under every answer</h3>
Wait for the first word, writing speed and cost. Press for the parts.
</td>
<td width="33%" valign="top">
<h3>Thumbs</h3>
A thumbs down is saved at once and offers reasons you can skip.
</td>
<td width="33%" valign="top">
<h3>Right first time</h3>
The share of answers you neither had to correct nor asked about again, week against week.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>What went wrong</h3>
By model and by project, each with the way to the answer.
</td>
<td width="33%" valign="top">
<h3>A weekly report</h3>
An agent reads about 20 runs, checks what agents claimed, and writes a note in your vault.
</td>
<td width="33%" valign="top">
<h3>Never in the way</h3>
A chat never waits. While Langfuse is away, runs wait in a queue.
</td>
</tr>
</table>

<p align="center"><img src="../docs/media/langfuse.png" alt="The week page" width="100%"></p>

## Install

| You need | For |
| --- | --- |
| Pi Roam 1.10+, Node 26.14+ | everything |
| Your own [Langfuse](https://langfuse.com) (default `http://127.0.0.1:3001`) with a project and its two keys | recording |
| `fnox` with `LANGFUSE_PI_ROAM_PUBLIC_KEY` and `LANGFUSE_PI_ROAM_SECRET_KEY` in its profile `pi-roam` (the [Secrets](../fnox-secrets/README.md) plugin keeps them there) | recording |
| `OPENROUTER_API_KEY`, there too | the right-first-time judge |
| [Automations](../automations/README.md) and a vault folder | the weekly report |

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins
# edit langfuse/profile.ts
cd langfuse && npm install --ignore-scripts
pi-roam plugin install "$PWD"
```

The folders and files that are yours, such as where the weekly report goes, are set in `profile.ts`.

## Use it

**Under an answer:** the wait for the first word, speed and cost, then thumbs up and down. "Open run in Langfuse" shows on the computer Pi runs on.

**Langfuse** in the sidebar has three tabs:

| Tab | What is there |
| --- | --- |
| **Week** | Right first time, runs of each day, speed, tokens and cost next to the week before, and what went wrong |
| **Went wrong** | Those runs, each with the way to its answer and the same thumbs |
| **Mark answers** | Do this first: it shows how far the check can be trusted. Until then no share is shown. Y, N and S work too. |

To leave a place out: Settings of a project or chat, Langfuse, **Record runs**. Nothing of later runs there is recorded.

| Counted as | When |
| --- | --- |
| Failed | the model gave no answer |
| Stuck on a tool | three failed calls in a row |
| Changed files, checked nothing after | files were written and nothing ran after the last change (notes and texts don't count) |
| Far more expensive than usual | above what 19 of 20 runs of the last four weeks cost, once 100 are known |
| Long wait for the first word | the same, by the wait of your own messages |
| Speed | written tokens by the time after the first one, for replies of 50 tokens or more that didn't hide their thinking |

## What is recorded, and where it goes

| Where | What |
| --- | --- |
| **Your Langfuse** | The request, the replies, every tool call with its result, tokens, cost and times. Keys, passwords, mail addresses and phone numbers are taken out first, texts over 20,000 characters are cut, pictures are named only. |
| **Jev** (OpenRouter, TypeSafe alone, storage and training refused) | Your request, the answer and your next message, shortened, with every long random text taken out too. At most $1 a week. |
| **This Pi** | A row of numbers for each run, with no text but the masked ones on your cards, at most three weeks. |

While Langfuse is away, runs wait in `plugin-data/superdao.langfuse/queue` (500 MB at most).

## The weekly report

The plugin makes a project in the sidebar, **Weekly agent report**, once. Open its automation and press **Run now** for a first report, or switch it on for every Monday at 09:00 (a missed Monday is caught up within three days). Remove the project and it doesn't come back.

It checks agents against your standing rules (by default `AGENTS.md` in your home folder) and builds on the last report. Its agents have no command line and no web, only five tools no other chat has: the week in numbers, a choice of runs, one run as text, save a finding, hand in the report. What a run holds comes marked as data, and the report may link to runs only, so no web address, picture or query can slip into your note. The model is the newest Claude Sonnet your providers offer; you can change it on the automation's page.

## Reference

<details>
<summary><b>How a run is told</b></summary>
<br>

A run goes from a message to the end of the agent's work; what you write meanwhile belongs to it. A helper's run is its own and
names the run that started it; its cost counts with that run under the answer. When something comes after a run's end (the chat is
shortened, a failed run goes on), its numbers are brought up to date and your thumb stays.

The chats from before the plugin came are read in the background after each start, a few at a time: the first time may take an
hour.

In Langfuse the counts are the scores `fact_*`; Jev's are `reply_*`, yours `owner_*`, the weekly report's `week_*`, and Langfuse's own evaluators, on trial, `trial_*`. What the weekly agent is told to do is in `weekly/instructions.ts`.

</details>

<details>
<summary><b>Keys</b></summary>
<br>

`LANGFUSE_PI_ROAM_PUBLIC_KEY`, `LANGFUSE_PI_ROAM_SECRET_KEY` and `OPENROUTER_API_KEY`, from fnox (profile `pi-roam`). Read when first needed, kept in the server's memory alone, and read again when one is refused.

</details>

<details>
<summary><b>Langfuse's own evaluators, on trial</b></summary>
<br>

Two of Langfuse's ready-made sets of questions read a short, masked version of each run and give the scores `trial_*`, which count
in no number. Once:

1. On OpenRouter make a key with a limit of $5 a month and a guardrail: zero data retention only, provider TypeSafe only.
2. In Langfuse, project `pi-roam`: Settings, LLM Connections, Project Connection. Adapter *TypeSafe*, name `openrouter`, upstream
   *OpenRouter*, the key, Create connection. Langfuse tries the key at once.
3. `node evaluators/setup.ts`. It can be run again; `node evaluators/setup.ts off` stops the trial and keeps its scores.

</details>

<details>
<summary><b>After an update of Langfuse</b></summary>
<br>

1. Open a chat, ask something, press "Open run in Langfuse": Messages shows the conversation in one piece.
2. The page Langfuse in Pi Roam shows no line about trouble at its top.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

`npm install --ignore-scripts` in this folder first: it holds a copy of the Automations plugin's contract. After a change of that one, `npm run automations`.

`npm test` and `npm run test:page` use a stand-in for Langfuse, Jev and fnox (`test/fakes.ts`). On a throwaway Pi set the `PI_LANGFUSE_*` variables of `env.ts` first, or it asks for your real ones. To look at the page with eight weeks of made-up runs: `test/demo.ts`.

</details>

---

[Changelog](CHANGELOG.md) · MIT: [licence](LICENSE), [notice](NOTICE)
