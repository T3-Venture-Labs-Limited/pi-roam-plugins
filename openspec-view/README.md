# OpenSpec

Your project's plan and its progress, right beside the chat. Read OpenSpec changes, see how far the tasks are, and ask the agent for the next step without opening a terminal.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="Needs the openspec command" src="https://img.shields.io/badge/needs-openspec%201.x-FFB547?style=flat-square">
  <img alt="Read only" src="https://img.shields.io/badge/project%20files-read%20only-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#limits-and-safety">Limits</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/openspec-view.mp4"><img src="../docs/media/openspec-view.gif" alt="OpenSpec: a change with its tasks and progress beside a chat, pinned above the message box" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/openspec-view.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Beside the chat</h3>
Active and archived changes and the main specs of the folder you are working in, updating as files change.
</td>
<td width="33%" valign="top">
<h3>Pinned progress</h3>
Pin a change above the message box with a task bar and done/total, the same on every device.
</td>
<td width="33%" valign="top">
<h3>Next step in one press</h3>
Implement, Update the plan, Explore, Archive: the request lands in the message box and you press Send.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<h3>Every project at once</h3>
The OpenSpec page lists all projects, the ones needing you first.
</td>
<td width="33%" valign="top">
<h3>Worktrees understood</h3>
Each change shows once, from the copy with the most ticked tasks.
</td>
<td width="33%" valign="top">
<h3>Never writes</h3>
It only reads the project. The agent does all the writing.
</td>
</tr>
</table>

[OpenSpec](https://github.com/Fission-AI/OpenSpec) is a way of planning work in files inside a project: each change has a proposal, specs, a design and a task list, and moves to an archive when done.

<p align="center"><img src="../docs/media/openspec-view.png" alt="A change and its tasks beside a chat" width="100%"></p>

## Install

```sh
npm install -g @fission-ai/openspec
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
pi-roam plugin install "$PWD/pi-roam-plugins/openspec-view"
```

Needs Pi Roam 1.10+, Node 26.15.1+, the `openspec` command (1.x) on the machine where the project is, and `git` if you want worktrees read. No keys.

## Use it

| Where | What you get |
| --- | --- |
| **Pane** (the session's **+** menu, or the progress button) | Active, Archived and Specs lists. Open a change for its files, grouped tasks and **Only open tasks**. **Check with OpenSpec** runs its validation. |
| **Progress button** (top bar) | The tasks of the worktree's own change (for example `3/8`), or how many changes are open. |
| **Pins** (above the message box) | Name, task bar, `done/total` and file state. Press to open, **×** to unpin. At most 20. |
| **OpenSpec page** (sidebar, or Home) | Every project. Those with a missing planning file, or all tasks ticked but not archived, come first. |

A change's page has one main button: **Finish the plan** while files are missing, **Archive** once every task is ticked, **Implement** otherwise. It never sends anything, and text you already typed is kept.

| Button | Command (when the folder has the OpenSpec commands) |
| --- | --- |
| Implement | `/opsx-apply <change>` |
| Update the plan, Finish the plan | `/opsx-update <change>` |
| Explore | `/opsx-explore <change>` |
| Archive | `/opsx-archive <change>` |
| New change | `/opsx-propose` |

Without those commands the same request is written out in words.

## Limits and safety

- It never changes a project's files and never sends a message for you.
- It only shows files inside an `openspec` folder, as text up to 1 MiB.
- What you see follows your rights on the machine: with Use, the whole project; with only Read, the session's folders. The OpenSpec page needs Use.
- Task boxes cannot be ticked here.

## Reference

<details>
<summary><b>Which projects are listed</b></summary>
<br>

The page looks for projects in Pi Roam's own projects, the stores registered with OpenSpec (a store is a separate folder that holds a
project's changes), and a list of folders (`~/projects` to start with): each folder itself and the folders right inside it, never the
whole disk. An Admin changes that list with the gear button.

</details>

<details>
<summary><b>Which copy and which state you see</b></summary>
<br>

- A change shows once, from the worktree copy with the most ticked tasks. A session working in a worktree sees that
  worktree's own copy of its own change (the worktree or branch is named like the change, or like its issue number).
- A change archived in any worktree counts as archived.
- File states are what `openspec status` says (written, not written, waiting for an earlier file, left out), except that a
  file with nothing in it shows as **empty**. Archived changes go by which files are there.
- Task counts follow OpenSpec's own rule for task lines.
- Names are made readable: `dev-42-search-filters` shows as DEV-42, “Search filters”.
- A project whose `openspec/config.yaml` names a store shows the store's changes.

</details>

<details>
<summary><b>Network drives</b></summary>
<br>

On Linux, a folder on a network or FUSE drive is read sparingly, because every look at a file there is slow. Nothing is
watched, `openspec` is not run (so there is no check), and worktrees are not read. The project is read when opened, when the
agent finishes a turn, and on **Refresh**. A network-drive project that uses a store cannot be shown: open a session in the
store's folder.

</details>

<details>
<summary><b>How it works</b></summary>
<br>

```mermaid
flowchart LR
  F["openspec/ folders in the project and its worktrees"] --> R["Read on the server with openspec and git"]
  R --> S["One shared copy, updated when files change"]
  S --> P["Pane, pinned changes, progress button, OpenSpec page"]
  P -->|"a button"| B["Request in the message box; you press Send"]
```

1. The server asks `openspec` which OpenSpec folder the session's folder belongs to, and `git` which worktrees exist.
2. It reads the changes from every worktree and picks one copy of each.
3. It watches the files and reads again shortly after a change, only the parts that changed. Everyone looking at the same
   project shares one read.
4. The page asks for a file's text only when you open it.

Agents get no tools: they use the `openspec` command and the project's files themselves.

### Main files

| File | What it does |
| --- | --- |
| `server.ts` | Starts the server parts. |
| `contract.ts` | The names, data shapes and permissions both sides share. |
| `reader.ts`, `pick.ts`, `tasks.ts` | Read a project, choose the copy that counts, count and group tasks. |
| `follow-project.ts`, `feed.ts` | Watch the files and share one read between everyone looking. |
| `planning.ts`, `projects.ts` | Serve one folder's project, and the list of all projects. |
| `pins.ts`, `pinned.tsx` | Keep and draw pinned changes. |
| `run.ts` | Run `openspec`, `git` and `stat` with a time limit and no shell. |
| `actions.ts` | The text the buttons put in the message box. |
| `web.tsx`, `session.tsx`, `app.tsx` | The page parts: pane, message box area, OpenSpec page. |
| `project-view.tsx`, `change-view.tsx`, `parts.tsx` | The lists and a change's page. |

### Data and outside services

The plugin keeps two things in Pi Roam's database: which changes are pinned to which chat, and the list of folders to look
in. It calls no outside service. It runs `openspec` with telemetry off, and `git` with read commands only.

The one setting is the list of folders on the OpenSpec page (at most 50). There are no keys and no environment variables. Each program it runs is stopped after 20 seconds, and only people who may write to a chat can pin in it.

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once at the repository root (shared tools and a copy of Pi Roam), then:

```sh
cd openspec-view
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format
npm run check
npm test
```

The tests run the real `openspec` and `git` on a repository they make, so both must be installed. There are no page tests.

For whoever changes the code:

- Pi Roam has no slot above the message box, so `AboveBox` in `session.tsx` puts its own element before the box. Look there
  first if pins ever show below it.
- What is remembered between reads is dropped by `forget` in `reader.ts`. Whatever you add to it, add to the test “ends up
  with what a fresh read finds”.
- The page keeps the text it shows until the next one is there (`load.ts`, `Part`) and draws each task on its own
  (`blocksOf`), so nothing moves while you read.

</details>

---

[Changelog](CHANGELOG.md) · MIT
