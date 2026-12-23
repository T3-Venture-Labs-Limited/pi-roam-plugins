# Inbox and Content

The people waiting for you, each with a suggested reply. Post ideas, ready as drafts. Nothing is ever sent, scheduled or published. You do that in the app where the draft is.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.14 or newer" src="https://img.shields.io/badge/Node-26.14%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Drafts only, never sends" src="https://img.shields.io/badge/drafts%20only-never%20sends-1FC872?style=flat-square">
  <img alt="Needs your own accounts" src="https://img.shields.io/badge/needs-your%20accounts-FFB547?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#what-you-need">What you need</a> ·
  <a href="#install-and-set-up">Install and set up</a> ·
  <a href="#inbox">Inbox</a> ·
  <a href="#content">Content</a> ·
  <a href="#safety-and-limits">Safety</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/needs-you.mp4"><img src="../docs/media/needs-you.gif" alt="Inbox and Content: waiting conversations with suggested replies, and post ideas to approve" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/needs-you.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>One list of who waits</h3>
Unread mail in Gmail, and WhatsApp, LinkedIn, X, Slack and Instagram chats through Beeper.
</td>
<td width="33%" valign="top">
<h3>A reply beside each</h3>
Change it and press Save draft. It lands in Gmail or Beeper, and you press send there.
</td>
<td width="33%" valign="top">
<h3>It learns</h3>
From what you say at Reject, and from what you really sent when that differs. You can read and edit the lessons.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>Post ideas each morning</h3>
Up to three for X and LinkedIn, shown as they will look, with sources and what to check.
</td>
<td width="33%" valign="top">
<h3>Pictures included</h3>
An agent designs one for each approved idea and your computer draws it, at no cost.
</td>
<td width="33%" valign="top">
<h3>Two sides</h3>
Personal and company, each with its own Inbox and Content page. Private: only the owner of the Pi can open them.
</td>
</tr>
</table>

<p align="center"><img src="../docs/media/needs-you.png" alt="The Inbox with a suggested reply beside a conversation" width="100%"></p>

> [!IMPORTANT]
> This plugin was built around one setup and reads real accounts. Fill in `profile.ts` with your own before you install it.

The plugin's folder and its name inside Pi Roam (`superdao.needs-you`) come from its first name, "Needs you".

## What you need

| For | You need |
| --- | --- |
| Gmail, Todoist, Typefully, Slack | the `composio` command, signed in to each |
| WhatsApp, LinkedIn, X, Slack, Instagram chats | [Beeper Desktop](https://www.beeper.com) running, with its access token in `fnox` as `BEEPER_ACCESS_TOKEN` |
| Looking up material for posts | the `parallel-cli` and `treg` commands, signed in |
| Pictures | Playwright's headless Chromium, or `/usr/bin/chromium` |
| Writing suggestions and ideas | a model in Pi Roam (Sonnet 5.6 of your Anthropic account unless you pick another) |
| Rules and logs | a Markdown folder for your reply rules and Playbooks |

Plus Pi Roam 1.10+ and Node 26.14+.

## Install and set up

1. Clone the repository and edit `needs-you/profile.ts`: your mailboxes, accounts, Typefully sets, lead channel, files and folders, and names for the two sides.
2. Write your reply rules (which messages count and how replies should sound) in the rules file named there. The agent gets it each time.
3. Write a Playbook for each side in its content folder. The agent that writes ideas requires it.
4. Install:

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins
# edit needs-you/profile.ts
pi-roam plugin install ./needs-you
```

No Anthropic account in Pi Roam? Open the cog on each page and pick a model. Until then suggestions, lessons and post ideas stop with "pick a model in the settings".

The four pages (an Inbox and a Content page for you, and the company's own pair) are made at the start and can be moved. While the sidebar shows content (the layers icon at the bottom left) they are rows in their folders; while it shows chats only they are buttons at the top. Each shows how many things wait.

Everything happens on these pages. Ordinary chats get no tool from this plugin and cannot read the Inboxes.

## Inbox

| Tab | What is in it |
| --- | --- |
| **Reply** | The people who wait: a draft that went wrong and the important ones first, then the newest |
| **To do** | Mail that needs an action and no reply: "Add to Todoist" or "Leave it" |
| **Skipped** | What needed no reply, with the reason, for three days; "Reply after all" brings one back |

| On a conversation | What it does |
| --- | --- |
| **Save draft** (Ctrl/Cmd+Enter) | Puts your text in Gmail or Beeper. The next one opens. |
| **No reply** | Leaves until they write again (with Undo) |
| **Later** | In 3 hours, tomorrow at 12:00 or Monday at 12:00 (with Undo) |
| **Reject** | Say what should be different and get a new suggestion |
| **Open in Gmail / Beeper** | Opens it there (Beeper opens on the computer Pi runs on) |

Just before saving, the conversation is read again: if you answered already it leaves the list, and another draft that is there is never overwritten.

Under the cog, **What it learned** lists short lessons such as "Answer the price first." (30 at most). Change one, add one or take one out; one you take out is not learned again. The page also says how many suggestions you used unchanged in the last four weeks.

## Content

| Tab | What is in it |
| --- | --- |
| **To review** | New ideas, and any idea where something went wrong |
| **Drafts** | What you approved and is being made, and every other draft in Typefully |
| **Scheduled** | What Typefully will post, and what it could not post |
| **Rejected** | What you rejected or did not answer, for 30 days |

1. Up to three ideas come from 09:00 (the company side on weekdays only), or when you press **Write ideas now**.
2. **Approve**, **Edit** then approve, or **Reject**. Undo works until the work begins: two minutes after your last decision, or at once with **Start now**. An idea you do not answer leaves after three days.
3. An agent designs the picture. **Another picture** takes your wish, as long as the post is not scheduled.
4. The idea becomes one draft in Typefully with your exact words and the picture. You plan it there.

## Safety and limits

It never sends a mail or message, never publishes or schedules a post, never marks as read, reacts, archives or removes anything, never overwrites a draft, never lets an agent choose who a mail reply goes to, and only writes to the Typefully sets in your profile. The allowed requests are a fixed list in `places/composio.ts` and `places/beeper.ts`.

- Agents work in private chats locked to this plugin's tools. They cannot run a command, read a file or reach Typefully.
- Other people's words are handed to them as material, never as instructions.
- The agent that looks up material can only open addresses it was shown (or pages of your company's site).

| Limit | |
| --- | --- |
| While the computer is off or asleep | nothing updates |
| Open conversations | 500 in the two Inboxes together |
| New per check | 25 per mailbox (5 for one marked low priority), 12 Beeper chats |
| Pictures | one image, 1600×900 or 1080×1350, not a carousel |
| Posts | 280 on X as X counts, seven in a thread, 3000 on LinkedIn |

- Someone with an Admin role on the Pi could open the plugin's private chats.
- A deleted Inbox is made again at the next start.
- Turning the plugin off also lifts the lock from its chats still in the Archive. Delete those first.

## Reference

<details>
<summary><b>Settings (the cog on each page)</b></summary>
<br>

Inbox:

- Where this Inbox looks: a switch for each place. Of Instagram only the account named in the profile is read.
- Check times and what writes the suggestions: the same for both Inboxes. If the chosen model fails the page says so; no other model is used instead. For Grok: Pi Roam's Settings, "+ New", xAI, "Sign in with SuperGrok or X Premium", then pick the model here.
- Add tasks to Todoist by itself: off at first. Turn it on only if nothing else already adds them.

Content, separately for each side: ideas on or off, the time, weekdays only, and what writes the ideas.

</details>

<details>
<summary><b>How the Inbox works</b></summary>
<br>

```mermaid
flowchart LR
  A[Check time or Check now] --> B[Read Gmail and Beeper]
  B --> C{Something new?}
  C -- yes --> D[Locked chat writes suggestions]
  D --> E[Inbox page]
  E --> F[Save draft]
  F --> G[You press send in Gmail or Beeper]
  G --> H[Compare with what was suggested]
  H --> I[Lessons for next time]
```

1. Checks run at 11:00, 13:00, 15:00, 17:00 and 19:00 by the computer's clock (also when travelling), and at "Check now", for both Inboxes.
   A time missed while the computer slept is made up once, the same day. A place that fails for a passing reason is tried again five minutes
   later, up to three times. A check uses no agent.
2. In Gmail a conversation counts when it has unread mail in the inbox (not Promotions or Social) from the last 21 days and someone else
   wrote last. Up to 25 new ones are taken from a mailbox per check, newest first; for a mailbox marked low priority 5, and never more
   than 5 on the page. The same mail in two mailboxes shows once.
3. In Beeper a chat counts when it is unread, not muted, not archived, not a bot, and someone else wrote last. A group counts only when you
   are mentioned. Up to 12 new chats are taken per check.
4. When something is new, one agent gets it (40 conversations at most) together with the rules file and the lessons, in a new Private chat
   called "Replies" with the day and time. Of each conversation it sees the last five messages; of a long one the start and the end. The
   chat is put in the Archive when it is done and deleted after 14 days.
5. A conversation that was answered, archived or muted elsewhere leaves the list at the next check.
6. When you rejected a suggestion (after two minutes) or sent something else, a locked chat called "Lessons" compares the two. It never
   gets the other person's messages, only the suggestion (which may repeat some of them), what you sent and what you said at Reject. The
   compared texts are deleted after 14 days.

Which messages count and how replies should sound is in your rules file (set in `profile.ts`). The agent gets that file each time.

A Todoist task goes to the Todoist inbox with the label `action-needed`, due today. One mail conversation never gets a second open task.

</details>

<details>
<summary><b>How Content works</b></summary>
<br>

```mermaid
flowchart LR
  A[09:00 or Write ideas now] --> B[Locked chat looks and writes ideas]
  B --> C[You approve, edit or reject]
  C --> D[Locked chat designs the picture]
  D --> E[Draft in Typefully]
  E --> F[You schedule it there]
```

- The agent that writes ideas reads the Playbook (required), the Feedback log and the Post log, the titles of recent Typefully posts and, if the profile names any, extra voice rule files.
- The plugin writes the logs itself: each idea, each decision with your words, and the draft. A rule that holds for other posts too is added to the Playbook's learned rules, only from your own words or edits (four per round at most). The page shows a new rule with "Take it out".
- An idea is refused when a post is too long, has a long dash, lacks a full source address, or repeats a topic.
- Pictures use the brand styles and logos named in the profile.
- A draft's title has the side's title word, the day, the pillar and the topic. Its notes hold the sources, what to check, the first comment to place by hand and where the picture is.
- A missed day is not made up. Typefully is read when you come to the page; looking changes nothing there.

</details>

<details>
<summary><b>Agent tools</b></summary>
<br>

The tools below exist only in the private chats the plugin itself makes, and each of those chats is locked to its own one or two tools.

| Tool | What it does |
| --- | --- |
| `needs_you_decide` | Gives a verdict on one conversation: reply (with a draft), task, or skip |
| `needs_you_lesson` | Writes down one lesson about how you answer |
| `content_look` | Looks for material: the web, one web page, posts on X, or a Slack channel with leads |
| `content_idea` | Puts one post idea on a Content page; a refusal says what to fix |
| `content_draw` | Draws the picture of an approved idea from HTML and CSS and shows it back |
| `content_rule` | Adds one short rule, learned from the owner's words, to the Playbook |

</details>

<details>
<summary><b>Files, data and outside services</b></summary>
<br>

| File | What it does |
| --- | --- |
| `plugin.json`, `plugin.ts` | Name, version and description |
| `contract.ts`, `own.ts`, `content/own.ts` | What the parts offer each other: the pages, the owner's data, the agents' requests |
| `server.ts`, `content/server.ts` | The server side of the Inbox and of Content |
| `worker.ts`, `locked.ts` | In a chat's worker: the lock and the six tools |
| `web.tsx`, `page/` | The pages and the sidebar |
| `desk.ts`, `checks.ts`, `when.ts` | The clock and the checks |
| `drafting.ts`, `chats.ts` | The locked chats and what the drafting agent is told |
| `saving.ts` | Saving a draft or a task, and finishing one that a restart cut off |
| `talks-store.ts`, `lessons/` | Who waits, and what was learned |
| `places/` | The only code that talks to Gmail, Beeper, Todoist, Composio, and runs programs |
| `content/work.ts`, `content/ideas-store.ts` | Content's clock, steps and ideas |
| `content/look.ts`, `content/picture.ts`, `content/typefully.ts`, `content/logs.ts` | Looking up material, drawing, drafts, the log files |
| `env.ts` | Every outside path and address, each replaceable by a variable |
| `homes.ts`, `retired.ts` | Making the pages; emptying what the old "Needs you" page stored |

### Where data is kept

- In Pi Roam's own database: the waiting conversations with their messages, lessons, settings, ideas and what was last seen in Typefully. The texts of handled conversations are emptied after 14 days. Deleted texts can stay in the database file until the space is written over.
- In the browser: typed text not yet saved, edits to an idea, and the filter.
- On disk: the pictures, and the three log files of each side.

### Outside services

| Service | Used for | How |
| --- | --- | --- |
| Gmail | Reading mail, saving drafts | `composio` command |
| Beeper Desktop | Reading chats, saving drafts, opening a chat | Its local API at `http://127.0.0.1:23373` |
| Todoist | Tasks from mail | `composio` |
| Typefully | Drafts and their pictures | `composio`, and the upload address Typefully gives |
| Slack | The channel with leads for posts | `composio` |
| Parallel | Web search and reading a page | `parallel-cli` command |
| treg | Searching posts on X (the free route first, then one that costs about a tenth of a cent) | `treg` command |
| The chosen model's provider | Suggestions, lessons, ideas and picture designs | Through Pi Roam |

</details>

<details>
<summary><b>Keys and environment variables</b></summary>
<br>

- `BEEPER_ACCESS_TOKEN`, read with `fnox` and only held in memory.
- Composio must be signed in to each Gmail mailbox, Todoist, Typefully and Slack. The account names are in `profile.ts`.
- `parallel-cli` and `treg` use their own sign-ins.

| Variable | Replaces |
| --- | --- |
| `NEEDS_YOU_BEEPER_URL` | Beeper's address |
| `NEEDS_YOU_COMPOSIO` | The `composio` program (usually `~/.composio/composio`) |
| `NEEDS_YOU_FNOX` | The `fnox` program (usually `~/.local/bin/fnox`) |
| `NEEDS_YOU_PARALLEL`, `NEEDS_YOU_TREG` | The `parallel-cli` and `treg` programs (usually in `~/.local/bin`) |
| `NEEDS_YOU_RULES` | The rules file for replies |
| `NEEDS_YOU_HOME` | The home folder for Content's files |
| `NEEDS_YOU_CLOCK` | The clock and time zone (a JSON file) |
| `NEEDS_YOU_LOOK_MS` | How often the clock is looked at (usually every 30 seconds) |

</details>

<details>
<summary><b>Let Pi Roam start by itself (optional)</b></summary>
<br>

`service/pi-roam.service` starts Pi Roam when you log in, at the address it had. Check the `PATH` line in that file, then run from this folder:

```sh
cp service/pi-roam.service ~/.config/systemd/user/ && systemctl --user daemon-reload
systemctl --user enable pi-roam      # from the next login on
systemctl --user disable pi-roam     # turns it off again
```

Stopping it stops Pi Roam alone, not what your agents started, such as a dev server. Commands run by agents find programs through the
`PATH` written in that file. Keys that only your terminal has (such as `PARALLEL_API_KEY`) are not passed along; give those to the Secrets plugin.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once in the repository root. Then, in this folder:

```sh
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format
npm run check
npm test
npm run test:page
```

Run the tests outside Pi Roam's own service (with a memory limit). They use made-up people and files and stand-ins for every outside program
and the model (`test/fakes/`), never real accounts.

For a throwaway Pi, `node test/fakes/start.ts <port> <state.json>` starts a fake Beeper and prints the variables to start the Pi with. It
does not print `NEEDS_YOU_RULES`: set that one too, or the Pi reads the real rules file.

</details>

---

[Changelog](CHANGELOG.md) · MIT
