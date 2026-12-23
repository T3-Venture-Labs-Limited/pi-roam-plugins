# Automations

Run an agent later, on a schedule, or when something happens. At a time, when a webhook is called, or when a file lands in a folder. Every run is logged.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="No API keys needed" src="https://img.shields.io/badge/keys-none%20needed-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#webhooks-and-watched-folders">Webhooks and folders</a> ·
  <a href="#limits-and-safety">Limits</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/automations.mp4"><img src="../docs/media/automations.gif" alt="Automations: the calendar of past and planned runs, and a new automation being made" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/automations.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Three ways to start</h3>
A time (once, daily, weekdays, weekly, every so many minutes, or a calendar rule), a webhook call, or a new file in a watched folder.
</td>
<td width="33%" valign="top">
<h3>A calendar of every run</h3>
Week and month views: what ran, what failed, what is planned. Press a run to open its chat at that run's own message.
</td>
<td width="33%" valign="top">
<h3>Ask for it in a chat</h3>
"Every weekday at 9, check my open pull requests." The agent makes the automation itself.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>Safe by default</h3>
Webhook and file automations start as read only, and event text is marked as untrusted.
</td>
<td width="33%" valign="top">
<h3>Nothing lost</h3>
A run is written down before it is delivered, so a restart does not lose it or run it twice.
</td>
<td width="33%" valign="top">
<h3>Import from ohmydsh</h3>
Brings over your ohmydsh schedules and triggers, switched off so nothing runs twice.
</td>
</tr>
</table>

A briefing every morning, a reaction to GitHub events, a summary of each new meeting transcript: each run gets the instructions you wrote, in a new chat or in one chat that is woken each time. It brings the schedules and triggers of [ohmydsh](https://github.com/T3-Venture-Labs-Limited/ohmydsh) to Pi Roam, on the same code.

<p align="center"><img src="../docs/media/automations.png" alt="The Automations page" width="100%"></p>

## Install

It has one package, `rrule`, and Pi Roam does not install packages for a plugin folder:

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins/automations
npm install --ignore-scripts
pi-roam plugin install "$PWD"
```

Needs Pi Roam 1.10+ and Node 26.15.1+. Desktop notifications use `notify-send` (Linux) or `osascript` (macOS). No outside service and no API key.

## Use it

Press **Automations** in the coding app's sidebar. The top of the page says how many runs failed in the last 24 hours and what runs next.

| Tab | What it shows |
| --- | --- |
| **Calendar** | A week or a month. A filled card ran, a dashed one is planned, a red one failed. A mark says a webhook, a file or a person started it. Past runs go back 90 days, plans a year ahead. |
| **Runs** | Every run, newest first. Filter by how it ended, one automation, what started it, or a day. |
| **All** | Every automation with when it runs, its last 12 runs as bars and an on/off switch. |

**New automation** asks where it lives, then what to start from:

| Start from | Runs when | The agent's tools |
| --- | --- | --- |
| Daily briefing | every day at 09:00 | all |
| Webhook | the webhook is called (secret token) | read only |
| GitHub webhook | GitHub sends `push`, `pull_request` or `issues` | read only |
| New file in a folder | a `*.pdf` lands in `~/Inbox` | read only |
| Meeting summary | a `transcript.md` lands in `~/meetings` | read only |
| Empty | every day at 09:00, with no instructions yet | all |

An automation's own page has the on/off switch, the next run, **Preview** (the exact text the agent will read), **Run now** (one run with a sample event), its settings (When, What the agent does, Where it runs, Limits), the webhook address and secret, and its runs by day. Changes are stored when you press **Save**.

Or just ask an agent:

- "Every weekday at 9, check my open pull requests."
- "Remind me on 24 December at 9:00."
- "When a PDF lands in ~/Inbox, summarise it."
- "Did the morning briefing work? Why not?"

**Pause all**, at the bottom of **All** and in Pi Roam's settings, stops everything from starting by itself. **Run now** still works.

## Webhooks and watched folders

The webhook address is `POST /x/superdao.automations/hook/<id>`; the automation's page shows it in full with a `curl` command to try. Every call must prove it is genuine:

| Proof | What the caller sends |
| --- | --- |
| Secret token (default) | `Authorization: Bearer <secret>` or `X-Trigger-Token: <secret>` |
| GitHub signature | `X-Hub-Signature-256`, signed with the secret |
| Standard Webhooks | `webhook-id`, `webhook-timestamp`, `webhook-signature` (at most 5 minutes old) |
| None | nothing, but only calls made directly from this computer are taken |

The secret is made on the automation's page and shown once. Other computers can reach the address only if Pi has a public address.

A watched folder is on the computer Pi runs on. The file name can be a pattern (`*`, `?`, `[abc]`, `{a,b}`). A file starts a run once it has stopped changing (8 seconds unless set otherwise), and the same file does not start it twice.

## Limits and safety

| | |
| --- | --- |
| Webhook and file runs | 12 an hour each (1 to 600), 60 an hour in total, 10 seconds apart. Schedules and Run now are not counted. |
| Event text given to the agent | 12,000 characters (200 to 100,000) |
| Webhook body | 1 MiB |
| Instructions | 50,000 characters |
| History | 90 days |
| Missed while Pi was off | Runs once when Pi is back, if at most 6 hours old (0 to 168) |
| Failures | A run that cannot be delivered shows a desktop notification; three in a row switch the automation off |

- An automation acts with the rights of whoever last made, changed or switched it on, checked again at each run. It never gets more.
- Read only means the agent can read files and documents but runs no commands and changes nothing. It does not limit which files it reads.
- With all tools switched on for a webhook or file, text from others could still try to mislead the agent.

## Reference

<details>
<summary><b>Placeholders in the instructions</b></summary>
<br>

The instructions may hold placeholders that are filled in for each run.

| Placeholder | Becomes | For |
| --- | --- | --- |
| `{{automation}}` | the automation's name | all |
| `{{received_at}}` | when the run started | all |
| `{{scheduled_for}}` | the time it was due | schedules |
| `{{event_fenced}}` | the whole event, marked as untrusted | webhooks, files |
| `{{event.title}}` | one field of the event (any field name, dots for nesting) | webhooks, files |
| `{{event_id}}`, `{{event_type}}` | the event's id and kind | webhooks |
| `{{file.path}}`, `{{file.name}}`, `{{file.dirname}}`, `{{file.dir}}`, `{{file.size}}`, `{{file.mtime}}` | about the file (`dirname` is the folder's name, `dir` its full path) | files |

A webhook or file prompt without `{{event_fenced}}` gets the event added at the end. A prompt is at most 50,000
characters.

</details>

<details>
<summary><b>Agent tools</b></summary>
<br>

Agents in a session get these tools (in a script they are under `superdao__automations__automation`):

| Tool | What it does |
| --- | --- |
| `superdao__automations__automation__make` | Makes an automation in the agent's session or in another place. |
| `superdao__automations__automation__read` | Reads one's settings, whether it is on and its next times. |
| `superdao__automations__automation__change` | Changes only the settings given. |
| `superdao__automations__automation__switch` | Switches one on or off. |
| `superdao__automations__automation__run` | Runs one once now, with a sample event or a given one. |
| `superdao__automations__automation__runs` | Lists the newest runs of one, or of all in reach, and how each ended (20 by default, at most 100). Never what came out: an answer may repeat text from an outside event. |
| `superdao__automations__automation__times` | Previews the next times of a schedule without making anything (5 by default, at most 20). |

`make` and `change` take `when`, which is one of: `once`, `daily`, `weekdays`, `weekly`, `interval` (every so many
minutes), `rule` (an iCal calendar rule), `webhook` or `file`. Besides `prompt` they take `description`, `session`
(`new` or `one`), `tools` (`all` or `read`), `model`, `location` (the folder), `title` (the session's name) and `limits`
(`perHour`, `catchUpHours`).

Agents cannot make or see a webhook's secret, pause everything or import. A person does those.

</details>

<details>
<summary><b>Time zones, summer time and missed runs</b></summary>
<br>

- A time follows this computer's time zone (the computer Pi runs on), unless you choose a fixed zone: 12:00 is 12:00 on
  its clock, also after you travel and its zone changes. Pi looks at the zone once a minute; nothing needs a restart.
- On the day the zone changes, each date and time runs at most once. Flying west, today's 12:00 that already ran does not
  run again. Flying east, a 12:00 the clock jumped over runs right away if it is at most 6 hours past (the “catch up”
  setting); later than that it shows as skipped in the runs.
- A fixed zone keeps a time in one place: 09:00 in New York, wherever you are. Automations made before version 0.2 keep
  the zone they were made with until you pick “This computer's” on their page.
- Summer time: 09:00 stays 09:00. A repeating time that the clocks skip has no run that day (a one-off one that follows
  this computer runs right after the jump); a time the clocks repeat runs once. “Every so many minutes or hours” counts
  real time.
- In a calendar rule, `DTSTART:20261224T090000` follows this computer and `DTSTART;TZID=Europe/Lisbon:20261224T090000`
  stays in Lisbon.
- A computer that does not change its zone by itself needs that done once after a flight.
- A time missed while Pi was off runs once when Pi is back, if it is at most 6 hours old (each automation's own setting,
  0 to 168 hours). Missed times never pile up.
- A one-off schedule switches itself off after its time.

</details>

<details>
<summary><b>Webhook answers and event filters</b></summary>
<br>

With "Only these events" you list event kinds to act on; the kind comes from `X-GitHub-Event`, `X-Event-Type`, or a `type` or `event` field in the body.

| Answer | Meaning |
| --- | --- |
| 202 | accepted, a run starts (or `filtered: true`: not one of the listed events) |
| 200 | the same delivery as before, nothing ran |
| 401 | not proven; the same answer whether the automation exists or not |
| 404 | proven, but the automation is off |
| 413 | body too large |
| 429 | over a limit, try again later |
| 503 | everything is paused |

</details>

<details>
<summary><b>Watched folders in detail</b></summary>
<br>

- The folder is on the computer Pi runs on, given as a full path or starting with `~/`. The file name can be a pattern:
  `*`, `?`, `[abc]`, `{a,b}`.
- A file starts a run once it has not changed for a few seconds (8 unless set otherwise, up to 600).
- Files that were there when you made it or switched it on never start it. The same file does not start it twice.
- You can add a condition: a JSON file beside the new one must hold a certain value (for example `status` is
  `completed` in `metadata.json`).
- Folders below are watched too. A scan every 5 minutes catches what was missed, down to 4 levels and skipping hidden
  folders, at most 5,000 files and folders. Files that landed while Pi was off are picked up.
- The agent is told where the file is and reads it itself. Its content is not put in the prompt.

</details>

<details>
<summary><b>How a run stands, and failures</b></summary>
<br>

- Webhooks and files start at most 12 runs an hour each (adjustable, 1 to 600) and 60 an hour over all automations, with
  at least 10 seconds between two runs of one (adjustable). Schedules and Run now are not counted.
- At most 12,000 characters of an event are given to the agent (adjustable, 200 to 100,000).
- How a run stands:

  | Word | Meaning |
  | --- | --- |
  | Starting | on its way to its session |
  | Running | the session has it |
  | Waiting for its session | 10 minutes later the session still hasn't come to it, for example because its other work was stopped |
  | Done | the agent finished with an answer (not: the answer is right) |
  | Failed | it never reached its session, or the agent's work broke off, with why |
  | Stopped | someone pressed Stop |
  | Skipped, Refused | nothing ran, with why; a skipped time stands on the day it was planned for |
  | Ignored | an event that rightly started nothing: a repeat, another kind, or while it was off |
  | Started | from before version 0.3, which didn't record how runs ended |
  | Result not known | its session was archived or removed before it told |

- The session tells how its run ended. If that gets lost (a crash), Pi asks the session within about 10 minutes, one that waits
  once an hour. This opens the session, never its agent.
- A run fails when it cannot be delivered, for example the owner lost their rights, no model is available, or the session
  does not take the message within 90 seconds. A failed run shows a desktop notification on the computer Pi runs on
  (`notify-send` on Linux, `osascript` on macOS). Three failures in a row switch the automation off. An agent that fails later
  shows as Failed, without a notification, and does not count toward the three.
- A file automation whose owner lost their rights is different: nothing is logged as a run and no notification shows, only
  a warning in Pi's server log.
- Runs are kept for 90 days, however often an automation runs. Of refused and of ignored calls each keeps the newest 100.
- Ignored calls show only on the automation's own page: not in the calendar, the log, the bars or the counts.
- Opening the page never wakes a session. Pressing a run opens its session; an archived one says “Not available”.
- Someone who may read an automation but not edit it sees its runs without the line of what came out and without what went
  wrong inside the session.

</details>

<details>
<summary><b>Import from ohmydsh</b></summary>
<br>

- Reads `~/.dsh` on the computer Pi runs on and never writes there.
- Everything is imported switched off, so nothing runs in both apps. Switch one off in ohmydsh before you switch it on
  here.
- By default times of day follow this computer's time zone; you can turn that off before importing.
- Each webhook needs a new secret and the new address.
- Importing again keeps what was imported before as it is now.
- Composio triggers are imported with their filter and allowed tools but cannot be switched on: there is no Composio
  source yet. ohmydsh's page and tools for connected accounts, trigger types and Composio actions a run may take without
  asking are not part of this plugin.
- A schedule that repeats in less than whole minutes is left out, and the import says why.

</details>

<details>
<summary><b>How it works</b></summary>
<br>

```mermaid
flowchart LR
  S["Timer"] --> C
  W["Webhook call"] --> C
  F["Folder watcher"] --> C
  C["Checks: on, paused, seen before, limits"] --> P["Run logged as pending, with its message"]
  P --> D["Delivery: check rights, find or make the session"]
  D --> A["Agent reads the instructions"]
```

1. Something happens: a time comes, a proven webhook call arrives, or a watched file settles.
2. The plugin checks it and, in one database write, logs the run and keeps its message.
3. Delivery checks that the owner may still do this, then sends the message to the right session, making one if needed. A
   busy session gets it when its current work ends.
4. If Pi stops in between, the pending run is picked up again and still happens once.
5. When the agent's work ends, its session tells the plugin how, with the first line of the answer and where the run's message is.

Two tables hold a run: `runs` is what the engine decides by (its newest 500 per automation, its shape unchanged since 0.1), `log`
is what people see. One write fills both, and at each start the log gets what it lacks. So version 0.2 can be put back and still
opens its data.

A new session uses the model you chose, else the place's default, else the first model offered there.

### Main files

| File | What it does |
| --- | --- |
| `server.ts` | Starts the server parts. |
| `contract.ts` | The names, data shapes, methods and permissions every part shares. |
| `store.ts` | The database: settings, runs, limits, pausing, time zone changes. |
| `automation.ts`, `settings.ts` | What a person or agent can do with one automation, and checking what they typed. |
| `runner.ts`, `deliver.ts` | The timer, and getting a run into its session. |
| `log-store.ts`, `log-read.ts`, `days.ts` | The log: what is written, what is read, and the runs of a day. |
| `report.ts`, `results.ts`, `line.ts` | A session telling how a run ended, asking it when nobody told, and the line of what came out. |
| `hook-route.ts` | The webhook address. |
| `watch.ts`, `engine/watcher.ts` | The folder watchers. |
| `access.ts` | What an automation is allowed to do. |
| `worker.ts`, `read-tools.ts` | The agents' tools, and the block on read-only runs. |
| `engine/` | Code taken over from ohmydsh and DSH: schedules, prompt text, webhook proofs, limits (see `NOTICE`). |
| `ohmydsh.ts`, `import.ts` | The import. |
| `page.tsx`, `calendar.tsx`, `log.tsx`, `list.tsx` | The Automations page and its three tabs; `route.ts` is their address, `where.ts` where it lives, `data.ts` what it asks. |
| `run-row.tsx`, `runs.tsx` | A run as a row, and where a press on it leads. |
| `automation-view.tsx`, `fields.tsx`, `make-form.tsx`, `sheets.tsx` | One automation's own page, making one, the import. |
| `app.tsx` | The app the page was before 0.4: sends its old addresses on. |

### Data and outside services

Settings, runs, seen webhook deliveries and known files are kept in Pi Roam's own database. Webhook secrets are kept in
Pi Roam's secrets store. The text of a run, which can hold the event's content, is kept only until it is delivered (after
that it is in the session); the run list never holds it, only the first line of each answer (at most 200 characters). The plugin calls no outside service; the agent's runs use
whatever model and tools the session has.

#### Environment variables (tests and trial installs)

- `AUTOMATIONS_LOCALTIME`: a link naming the time zone, used instead of `/etc/localtime`.
- `AUTOMATIONS_LOOK_MS`: how often the clock and zone are checked, instead of once a minute.
- `AUTOMATIONS_ASK_MS`: how often runs without an end are asked for, instead of every 10 minutes.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once at the repository root (shared tools and a copy of Pi Roam), then:

```sh
cd automations
npm install --ignore-scripts
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format
npm run check
npm test            # server tests; PI_ROAM_BROWSER_TESTS=1 with CHROMIUM_BIN adds the hot-swap probe
npm run test:page   # page tests
```

Never change the machine's time zone to try this: point `AUTOMATIONS_LOCALTIME` at a link of your own (to
`/usr/share/zoneinfo/Europe/Lisbon`) when you start a trial Pi, and replace the link.

For whoever changes the code: a schedule that follows the computer is stored without a zone (a rule with a plain local
`DTSTART`, or a one-off with the zone `computer`). The store remembers which zone its next times were written for and moves
them in one step when that changes (`store.ts`, `onClock`). Version 0.1 cannot read such a schedule, so do not go back once
there is one.

To look at the pages with made-up runs and a fake model, start `test/demo.ts` (its head says how).

</details>

---

[Changelog](CHANGELOG.md) · [Notices for borrowed code](NOTICE) · MIT
