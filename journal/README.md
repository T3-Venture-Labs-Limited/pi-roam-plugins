# Journal

A guided morning and evening journal that stays in your own notes. One Markdown file a day in your Obsidian vault, a Board with your habits and promises, and an optional AI guide.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.14 or newer" src="https://img.shields.io/badge/Node-26.14%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Notes stay in Obsidian" src="https://img.shields.io/badge/notes-Obsidian%20Markdown-7C3AED?style=flat-square">
  <img alt="AI guide optional" src="https://img.shields.io/badge/AI%20guide-optional-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install-and-set-up">Install and set up</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#what-it-writes-in-your-notes">Your notes</a> ·
  <a href="#the-guide">The guide</a> ·
  <a href="#safety-and-limits">Safety</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/journal.mp4"><img src="../docs/media/journal.gif" alt="Journal: a morning check-in, the evening, and the Board with habits and promises" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/journal.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Six minutes, then two</h3>
Morning: how you arrive, a story, one question, one promise, your habits. Evening: how it went, a line, a short exercise.
</td>
<td width="33%" valign="top">
<h3>Your files</h3>
Answers go into the daily note in your vault. A line you wrote yourself is never changed.
</td>
<td width="33%" valign="top">
<h3>A Board, no streaks</h3>
30 days of habits, your promises and how they went, and what your notes show, with the numbers.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>A guide, if you want one</h3>
It reads recent notes, picks a story and answers what you write. One switch turns it off.
</td>
<td width="33%" valign="top">
<h3>Gentle reminders</h3>
A notification and a mark in the sidebar, only for what is not done.
</td>
<td width="33%" valign="top">
<h3>Private</h3>
Only the owner of the Pi can open it.
</td>
</tr>
</table>

<p align="center"><img src="../docs/media/journal.png" alt="The Journal page" width="100%"></p>

## Install and set up

| You need | |
| --- | --- |
| Pi Roam 1.10+ and Node 26.14+ | |
| A vault folder with a `Journal/` folder | its path is set in `profile.ts` (or `JOURNAL_VAULT`). Obsidian need not be running. |
| `Journal/Stories.md` and `Journal/Exercises.md` | you write them (form below); the plugin does not make them |
| `notify-send` | optional, for notifications |
| A model in Pi Roam | optional, for the guide |

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins
# edit journal/profile.ts
pi-roam plugin install ./journal
```

1. Edit `journal/profile.ts` first: the guide uses the name, the crisis lines and the vault folder set there. Check the crisis lines are right for where you live.
2. Make `Journal/` in your vault and add the two lists.
3. Open **Journal**. It is made once, in the top folder named "Personal", or at the top of Pi if there is none; you can move it.
4. Look under the cog: reminder times, notifications, and the guide. With no Anthropic account in Pi Roam, pick the guide's model there, or it can't answer (the cog says why). The guide is on from the start, so switch it off before you write if you do not want your notes sent to a model.

### Stories and exercises

Each entry is a `##` heading, its fields, an empty line, and the text:

```md
## The title
- id: a-short-id
- themes: starting, patience
- source: Where it comes from
- link: https://example.com/page
- question: What would you start today?

The story itself.
```

- `id` is up to 60 lower-case letters, digits and dashes, and must be different for each entry. `id`, the title, `source` and the text are
  needed. `themes` and `link` are optional; a `link` must start with `http://` or `https://`.
- A story also needs a `question`.
- An exercise has `when` (`morning`, `evening` or `both`; `both` if left out) and `minutes` (1 to 60; 2 if left out) instead. Only the
  evening shows exercises, and only those of 5 minutes or less that are not marked `morning`.

An entry that lacks something is left out, and the settings name it.

## Use it

The page has two tabs, **Today** and **Board**. A check-in shows one thing at a time.

| | What happens |
| --- | --- |
| **Morning** (about 6 minutes) | A tap for body and head, a story, one question, one promise ("When I finish my coffee, I will …") and your habits. "Just the promise" skips to the promise; at weekends it is the main button. |
| **Evening** (about 2 minutes, from 17:00) | How the promise went, what got in the way, a line about the day, your habits, and a short exercise with a timer. |
| **Board** | The last 30 days of each habit, your newest promises, and up to three things your notes show (after 14 days). No streaks and no scores. |

- Missed the evening? The next morning starts with one tap about that promise (for promises of the last three days).
- On a story: "Another story", or "Not for me" to leave it out for good.
- What you type is kept while you go. Another device goes on where you were, and offline it is kept in the browser and sent later, within a week.
- A day lasts until 04:00. An unfinished check-in is offered again for seven days.

Reminders come at 11:00 and 21:00 by the computer's clock; change them under the cog. More than three hours late, only the mark comes. A phone gets no notification, since Pi Roam has none; the page works there.

## What it writes in your notes

Your answers go under `### Morning` and `### Evening` inside `## Journal` (the headings are made if missing). The text is always English,
because the Board reads it back.

```md
### Morning

- Body: good. Head: calm.
- Story: The title (Where it comes from)
- What would you start today?
  The first page.
- Promise: When I finish my coffee, I will write the first page.

### Evening

- Promise kept: partly. In the way: Low energy.
- A good walk.
- Exercise: Breathe slowly.
```

Habit ticks and how a promise went are written as you tap. The rest is written when you finish. A question, story or exercise you skipped
leaves no line.

- Apart from the tick of a habit, a line you wrote is never changed. When you change a finished part, the journal replaces its own earlier
  lines only if they are still exactly as it wrote them; otherwise the new ones come after.
- A change you make in Obsidian at the same moment stays: it waits while the note is being saved, reads it again right before writing, and
  looks once more after. If the note keeps changing it gives up and says so.
- A note that isn't UTF-8 text is left alone.

A new day's note is made from `Templates/Daily Template.md` in your vault (with `{{date}}`, `{{date:dddd}}` and `{{title}}` filled in), or gets properties, a date heading and `## Journal` without one. Habits are the `- [ ] Name` lines under a heading with the word "habits" in it.

## The guide

The guide is a private chat the plugin starts for one piece of work:

| When | What it does |
| --- | --- |
| From 05:00 to 17:00 if the day is not prepared and you have not begun the morning, and for tomorrow once the evening is finished | Picks a story and an exercise, writes a question, an opening line and why this story |
| After you finish a part in which you wrote an answer or a line | Answers you (at most 90 words) |
| Sunday from 17:00 | Looks back on the week (at most 110 words). With fewer than three days of notes it says so without asking a model |

"Keep this in my note" puts an answer into your note as `- From the journal, not my words: …`.

What it is sent: its instructions, the text and ticked habits of your notes of the last 14 days (the last 7 for the look back), and
`Journal/Patterns.md` and `Journal/Concepts.md` if you have them (not for the look back). To prepare a day it also gets the lists of stories
and exercises. Long notes and files are cut.

Its instructions tell it: no medical advice, no diagnosis, and if you write about lasting dread, hopelessness or harming yourself, to answer only that, with care, and point to a crisis line. These are instructions to the model, not something the code can check.

## Safety and limits

- Only the Pi's owner can open the page. Only a guide chat's own agent can hand in a result.
- The only files it writes are the day notes. It never deletes one, and leaves a note that isn't UTF-8 text alone.
- It reads notes of the last 120 days, only those named `YYYY-MM-DD.md` directly in `Journal/`.
- The guide makes at most 12 chats a day; each is private and deleted shortly after it is done.
- The page is in English.

## Reference

<details>
<summary><b>Guide tools and checks</b></summary>
<br>

Only a guide chat has these three tools. It can use no other tool, and other chats do not get them.

| Tool | What the agent gives |
| --- | --- |
| `journal_plan` | `story` and `exercise` (ids from your lists), `question`, `why`, `opening`, and `days` (the dates of the notes it speaks of) |
| `journal_answer` | `text` and `days` |
| `journal_look` | `text` and `days` |

The server checks each result and refuses one that names a story or exercise that is not on offer, speaks of a day that has no note
(`days`, or a date such as "14 December"), puts words in double quotation marks that are not in what it was given, or is too long. These
checks do not make the rest of what it writes true.

#### Limits of the guide

- At most 12 chats a day. A day's preparation or look back is tried at most twice, an answer once.
- A piece of work that takes ten minutes is given up.
- Each chat is named "Journal" and the date, is private, and is deleted shortly after it is done.
- It uses Sonnet 5.6 of your Anthropic account until you pick another model. Calls count against that account.
- Under the cog you can switch it off: then nothing is sent to a model, and stories come in turn.
- When it fails, the page works on, and the reason is under the cog with "Try again".

</details>

<details>
<summary><b>How it works</b></summary>
<br>

```mermaid
flowchart LR
  Page[Journal page] <--> Server[Plugin on the server]
  Server <--> Notes[(Journal folder in your vault)]
  Server <--> Store[(Plugin's own tables)]
  Server --> Notify[notify-send]
  Server -->|recent notes| Chat[Private guide chat]
  Chat -->|one tool call| Server
  Chat <--> Model[AI model]
```

1. At start the plugin makes the Journal if it is missing.
2. It follows the `Journal/` folder, and every half minute looks at the clock and the notes. That look also sends reminders and starts or
   tidies up guide chats.
3. The page reads the day from the server. What you type is sent after a short pause; finishing writes it into the note.
4. A story is the one offered longest ago. One does not come back within 60 days, and an exercise not within 7, unless none else is left.
5. In every chat's worker a small check runs: in a chat that began with the journal's request it blocks every tool but the three above.

| File | What it does |
| --- | --- |
| `plugin.json`, `plugin.ts` | The plugin's name, `superdao.journal` |
| `contract.ts`, `own.ts` | What the page, server and guide chats say to each other |
| `server.ts`, `worker.ts`, `web.tsx` | The three entry points: server, chat worker, browser |
| `homes.ts` | Makes the Journal in the Personal folder |
| `keeper.ts` | The day at hand, and every change you make |
| `note.ts`, `files.ts` | What is read in a note, and writing it safely |
| `library.ts` | Reads the lists and picks what comes next |
| `board.ts` | The Board's numbers |
| `desk.ts`, `when.ts`, `remind.ts` | The clock, the rules for days and times, the notification |
| `guide.ts`, `locked.ts` | The guide's work, its checks, its tools and the tool block |
| `store.ts` | The plugin's own tables |
| `env.ts` | Paths and environment variables |
| `messages.ts` | The page's texts |
| `page/` | The page |
| `test/` | Tests and a made-up vault |

</details>

<details>
<summary><b>Where data is kept and outside services</b></summary>
<br>

- Your journal: `Journal/YYYY-MM-DD.md` in the vault.
- In Pi Roam's data (`pi-roam paths` shows where): what you typed, what each day offered, the answers, the lines the journal wrote, stories
  you refused, your settings and the guide's chats. What you typed and the answers are dropped after 14 days, so words of a check-in you
  never finished are gone then.
- In the browser: what is typed and not yet sent.

### Outside services

The AI model you picked, through Pi Roam, when the guide is on. `notify-send` for notifications. The plugin calls nothing else and needs no
key of its own. A story's link opens in your browser only when you click it.

</details>

<details>
<summary><b>Settings and environment variables</b></summary>
<br>

Under the cog:

| Setting | From the start |
| --- | --- |
| Morning and evening reminder times | 11:00 and 21:00 |
| Show a notification on the laptop | On |
| Let the journal read your recent notes (the guide) | On |
| What reads and answers (the model) | Sonnet 5.6 of your Anthropic account |

### Environment variables

Set them for the Pi Roam server. They exist for tests and throwaway Pis, and `JOURNAL_VAULT` also points at your vault if it is elsewhere.

| Variable | What it names | Without it |
| --- | --- | --- |
| `JOURNAL_VAULT` | The vault's folder | the folder in `profile.ts` |
| `JOURNAL_CLOCK` | A JSON file `{ "now": <epoch ms>, "zone": <time zone> }` used instead of the clock | The computer's clock and time zone |
| `JOURNAL_LOOK_MS` | How often the clock is looked at, in milliseconds | 30000 |
| `JOURNAL_NOTIFY` | Full path of the notification program | `notify-send` |

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once at the repository root, then:

```sh
cd journal
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format && npm run check && npm test && npm run test:page
```

Run tests in a box with a memory limit, outside Pi Roam's own service, for example
`systemd-run --user --scope --quiet --collect -p MemoryMax=4G -p MemorySwapMax=0 npm test`. They use a made-up vault and a test model.

For a throwaway Pi, `node test/start-vault.ts <folder>` makes a made-up vault and prints the variables to start the Pi with. Without them
the plugin would read your real notes.

```sh
env $(timeout 60 node test/start-vault.ts /tmp/roam-test/journal-vault) \
  pi-roam server --dir /tmp/roam-test/journal --port 8911
# in a second terminal, in journal/
timeout 300 pi-roam plugin install "$PWD" --yes --dir /tmp/roam-test/journal
```

`pi-roam server` runs until you stop it (Ctrl+C). Delete the two folders afterwards.

</details>

---

[Changelog](CHANGELOG.md) · MIT
