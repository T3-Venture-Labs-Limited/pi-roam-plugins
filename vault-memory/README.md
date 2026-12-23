# Memory in your vault

What your agents know about you, as notes you can read and fix. Plain Markdown in your Obsidian vault, one line per memory, given to every chat of yours.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.14 or newer" src="https://img.shields.io/badge/Node-26.14%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Notes stay in Obsidian" src="https://img.shields.io/badge/notes-Obsidian%20Markdown-7C3AED?style=flat-square">
  <img alt="Needs an OpenRouter key for picking" src="https://img.shields.io/badge/for%20picking-OpenRouter%20key-FFB547?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#the-notes">The notes</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#privacy-and-safety">Privacy and safety</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/vault-memory.mp4"><img src="../docs/media/vault-memory.gif" alt="Memory in your vault: the wall of remembered lines, the map and settling a contradiction" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/vault-memory.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>No black box</h3>
Memories are ordinary lines in Markdown notes. Edit them in Obsidian or on the page.
</td>
<td width="33%" valign="top">
<h3>In every chat</h3>
About you in full, plus the rules of the project the chat works in, plus lines that fit your message.
</td>
<td width="33%" valign="top">
<h3>Who said it, and when</h3>
Every line carries its source and date. Newer wins, and you win over a file.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>Remember this</h3>
Say "remember that …" or "forget that …" in any chat, with Undo on the page.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>A Memory page</h3>
Wall, Map, Timeline and To settle, with Undo.
</td>
<td width="33%" valign="top">
<h3>Looks things up</h3>
Agents search your vault and project folders and answer with file, line and date.
</td>
<td width="33%" valign="top">
<h3>Only you</h3>
Guests get nothing, and only a message you typed can change a memory.
</td>
</tr>
</table>

In a place's Settings it is listed as "Memory from Obsidian"; inside Pi Roam it is `superdao.vault-memory`.

<p align="center"><img src="../docs/media/vault-memory.png" alt="The Memory page" width="100%"></p>

## Install

| You need | For |
| --- | --- |
| Pi Roam 1.10+, Node 26.14+ | everything |
| An Obsidian vault with a `Memory` folder (path set in `profile.ts`) | everything |
| `fnox` and an OpenRouter key (`OPENROUTER_API_KEY` in [Secrets](../fnox-secrets/README.md)) | picking lines that fit, and looking up documents |
| `git` | dating passages from a repository |

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
cd pi-roam-plugins
# edit vault-memory/profile.ts
pi-roam plugin install ./vault-memory
```

Without the key the notes are still given to chats, but no extra lines are picked and lookups fail. Picking costs about a tenth of a cent a message.

## The notes

They are in the `Memory` folder of your vault:

| Note | What is in it | Who gets it |
| --- | --- | --- |
| `About me.md` | About you | Every chat of yours, in full (without its History) |
| `Projects/<name>.md` | One note per project | Chats working in one of its folders get its "Always" part |
| Other notes, such as `People and things.md` | Lists | Lines are added when a message needs them |

A project note looks like this:

```md
---
type: memory
folders:
  - "~/projects/bakery"
retired:
  - "~/projects/old-bakery"
---
# Bakery

## Always
- The bakery opens at seven. (you, 2026-12-01)

## Details
- The oven needs forty minutes. (file, 2026-11-05)

## History
- Until 2026-12-10: Flour comes from the old mill. (you, 2026-11-01)
```

- A line ends with who said it and when: `(you, 2026-12-14)` for you, `(file, 2026-12-10)` for something taken from a document.
- `folders` says which chats belong to the project; the closest folder wins. Folders under `retired` are never searched.
- "About me" should stay under 3000 characters and an "Always" part under 2500.

## Use it

**In a chat** there is nothing to switch on. In a project's folder the agent already has the "Always" lines. Up to six more lines that fit your message are added (at most 30 per chat). To search your documents, ask: "look up what we decided about the oven". Agents also do this on their own before asking you something you may have written down.

Say "remember that …", "that changed, it is now …" or "forget that …", and the agent saves it in that turn, as your words from today, and says in one line what it saved where. When the new line touches something remembered already, the agent sees that first and says whether it takes its place; the old line then goes to the note's History. Everything saved this way is on the Timeline, marked "saved in a chat", with Undo.

Only a message the owner typed in that chat can do this, and only while nothing else came in with or after it. A guest, a widget, an automation, another chat's agent and a subagent are refused, and so is a line with a password or key in it. A rule for how every agent works belongs in `~/AGENTS.md`, and agents are told so.

**The Memory page** is at the top of the sidebar, with the number of questions waiting.

| View | What you see |
| --- | --- |
| **Wall** | Every line as a block: the colour says who said it, a faint one is old, a yellow one waits for you |
| **Map** | The projects, people, companies and tools named in the lines, and how they connect |
| **Timeline** | What was learned and changed, newest first, with Undo. "Still true?" goes through old lines. |
| **To settle** | Two statements that disagree: choose one (`1` / `2`), "Both are true", "Something else…" or "Later" |

The box at the top finds a line while you type. Press Enter to try your words as a message: it shows which lines an agent would get.

**Switches:** in the Settings of Pi, a folder or a chat, under "Memory from Obsidian", "Your notes" (getting them, and saving in them when you say so) and "Your documents" can each be switched off for that place and everything below it.

## Privacy and safety

- Only the owner gets the memory. A run that answers a guest gets no notes and cannot look anything up. A run no person started gets them only where nobody but owners is let in.
- What goes to OpenRouter (for Jev, a small scoring model): your message, the end of the answer before it, note lines, a line to remember, and for a lookup the question and pieces of documents. Anything that looks like a secret, email address or phone number is removed first; storage and training are refused.
- The notes given to a chat and the passages a lookup returns are not changed. An agent with a shell on the machine can read and edit the files directly.
- Documents are only read. A password or key is not saved, neither from the page nor from a chat.

| Know this | |
| --- | --- |
| A note | makes sure an agent knows a rule, not that it follows it |
| The Map | only knows names written in the lines; a nickname is missed |
| Contradictions | are not found automatically: add them to `Memory/To settle.md` |
| Not built | an evening check that suggests what to keep and finds contradictions by itself |

## Reference

<details>
<summary><b>Questions to settle: the file format</b></summary>
<br>

New contradictions are not found automatically yet. To settle shows what is in `Memory/To settle.md`, which you or an agent can add to. The
`type` line at the top matters: it keeps this file from being read as memories.

```md
---
type: memory-questions
---
# To settle

## 1. Which account pays for flour
- 2026-12-10 (you): The new account.
- 2026-12-16 (file, ~/projects/bakery/plan.md): The old savings account.
- Why it isn't clear: An agent wrote the newer one.
- Note: Bakery
- Line: Invoices for flour
- In use: first
- **Answer:**
```

`Note` is the note the answer goes into, `Line` is how the line begins that the answer replaces, and `In use` (`first`, `second` or
`neither`) says which side agents get now. `Line` and `In use` may be left out; so may `Note` when you keep what agents already get.
Answering on the page or by typing after "Answer:" both work. Settling changes the note, never the document that disagrees.

</details>

<details>
<summary><b>Agent tools</b></summary>
<br>

- Two blocks of text in the prompt: the notes, and the lines that fit (not a tool).
- `superdao__vault_memory__tools__look_up`: searches the vault and the project's folders (and another project's when named) and answers at
  most four passages with file, line and date, or that nothing fits.
- `superdao__vault_memory__tools__remember`: saves one line, in the project's note or a named one, in place of an old line or beside it. It answers "touches" with the old lines, and saves nothing, until the agent says how they go together. A line to replace or forget must be given word for word.
- `superdao__vault_memory__tools__forget`: takes one line out.
- `superdao__vault_memory__tools__make`: makes a set of switches in this chat or in a place where the agent may.
- `superdao__vault_memory__tools__config`: reads which switches are off.
- `superdao__vault_memory__tools__switch`: turns one switch on or off.

The last three can be taken from agents with the `manage` switch.

</details>

<details>
<summary><b>How it works and the index</b></summary>
<br>

```mermaid
flowchart LR
  N[Notes in the vault] --> P[About me and the project's Always lines]
  M[Owner's message] --> J[Jev picks fitting lines]
  N --> J
  P --> C[The chat's prompt]
  J --> C
  D[Documents] --> I[Word index] --> R[Jev ranks passages] --> A[Agent's answer]
```

1. When a run starts, the server checks the switches and who the run works for. If everyone is an owner it sends the notes, chosen by the
   folder the chat or its project works in.
2. For a new message of the owner it also asks Jev which other lines are needed. Jev is a small model that only scores; it is asked through
   OpenRouter. A short go-ahead such as "yes, continue" asks nothing. It gets two seconds; without an answer the chat keeps the lines it had.
   After three failures in a row Jev is left alone for five minutes.
3. A lookup finds up to 40 passages by their words in the index, lets Jev score them, and answers the best four. Where two contradict each
   other the newer comes first and the other is marked `older`. A passage's date comes from its text, from git, from the document's own
   date, or else from the file.

4. To remember something, the server first checks that an owner typed a message in that run and that nobody else had a hand in it. Jev then says for each remembered line whether the new one repeats, corrects or outdates it. Without Jev the line is saved and the agent is told that nobody looked. A new line goes under the heading of the closest line in its note.

The index covers Markdown files only, in the vault and the folders named in project notes. It skips folders starting with a dot and folders
named journal, inbox, memory, archive, archived, node_modules, vendor, dist, build, target, fixtures, templates, licenses, skills, venv or
`__pycache__`, documents that say they are superseded or obsolete, and the text of files over 400,000 bytes. It does not follow links inside
a folder. It runs in its own process, reads laptop folders every 10 minutes and network drives every hour, and starts 20
seconds after Pi.

</details>

<details>
<summary><b>Files and where data is kept</b></summary>
<br>

| File | What it does |
| --- | --- |
| `server.ts`, `agent-server.ts` | The server side: switches, who may ask, telling a chat, looking up |
| `worker.ts`, `chat-memory.ts`, `conversations.ts` | In a chat's worker: the prompt blocks and the lookup tool |
| `access.ts` | Decides whether a run works for the owner only |
| `vault.ts`, `notes.ts`, `folders.ts`, `links.ts` | Reading the notes and finding the project for a folder |
| `picking.ts`, `jev.ts`, `masking.ts` | Choosing lines, asking Jev, taking secrets out first |
| `documents.ts`, `indexer.ts`, `indexer/main.mjs` | Looking up documents and keeping the index |
| `page-server.ts`, `memory-desk.ts`, `writing.ts`, `changes.ts`, `questions.ts` | The page's server side: safe writing, undo, To settle |
| `web.tsx`, `page/` | The Memory page and the switches |
| `env.ts` | Outside paths and addresses, each replaceable by a variable |

### Where data is kept

- The memory itself: the notes in the vault. Deleting anything below loses no memory.
- In `superdao.vault-memory/` in Pi's data folder: `documents.db` (the index), `changes.json` (the last 300 changes, for Undo) and
  `versions/` (earlier versions of each note the page changed, kept 30 days).

</details>

<details>
<summary><b>Environment variables</b></summary>
<br>

| Variable | What it replaces |
| --- | --- |
| `VAULT_MEMORY_HOME` | The home folder that `~` in a note means |
| `VAULT_MEMORY_VAULT` | The vault folder |
| `VAULT_MEMORY_FNOX` | The `fnox` program (usually `~/.local/bin/fnox`) |
| `VAULT_MEMORY_JEV_URL` | Jev's address |
| `VAULT_MEMORY_TELL_MS` | How long a chat waits for its notes (5 seconds) |
| `VAULT_MEMORY_QUIET_MS` | How long a note must be left alone before an outside change counts (60 seconds) |
| `VAULT_MEMORY_FIRST_MS` | When the documents are first read after a start (20 seconds) |

</details>

<details>
<summary><b>Editing details</b></summary>
<br>

- A note that grew past its size in Obsidian is still given whole, but the page refuses to make it longer.
- In a line's edit field, Ctrl+Enter (or Cmd+Enter) saves and Escape leaves. A changed line moves to the note's History; a forgotten one is removed from the note.
- Notes are written by the page and by "remember this" (or by whoever edits the file), one file replaced whole or not at all, and only while it still says what was read.
- A note that is full refuses a new line until something goes. A line that runs over several lines can only be changed in Obsidian.
- A change made in Obsidian or by an agent appears on the Timeline about a minute later, marked as made outside the page.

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

The tests use a made-up vault and stand-ins for Jev and `fnox` (`test/fakes.ts`). A throwaway Pi reads the real notes unless the
`VAULT_MEMORY_*` variables name another folder.

</details>

---

[Changelog](CHANGELOG.md) · MIT: [licence](LICENSE)
