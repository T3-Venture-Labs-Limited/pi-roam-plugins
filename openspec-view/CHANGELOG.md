# Changelog

## [Unreleased]

Made on 2026-12-22. The version number is still 0.1.0.

### Added

- Pin changes to a chat: they show above its message box with their progress and files, and follow the files. A chat started
  from the OpenSpec page has its change pinned already.
- A way back to the chats from the OpenSpec page.

### Changed

- A new look: cards with a progress ring, readable names, one next step per change with the other steps in a menu, and tasks
  in groups that fold.
- A project is read once per change of its files, however many look, and only where it changed: about 2 ms instead of 230.
- The folders looked in at first are in `profile.ts`.
- A licence file (MIT).

### Fixed

- The views stay where they are: a task added, another worktree taking the lead, a change gone for a moment or another tab no
  longer move or empty them.
- Changes that were missed now show: a worktree switching branch, an edit to an archived change, and files in a folder or
  spec named `archive`.
- A file watcher that cannot start is retried after a while, not at every change.
- Tests and examples use invented names, places and numbers.

## [0.1.0] - 2026-12-22

### Added

- The OpenSpec pane beside a session: active and archived changes and main specs, a change's files and tasks, and OpenSpec's
  own check.
- A progress button in the session's top bar.
- The OpenSpec page with every project, those needing you first, and a list of folders to look in.
- Buttons for the next step (implement, update the plan, explore, archive, new change) that fill in the message box and send
  nothing.
- Worktrees, OpenSpec stores and network drives are handled, and the views update when files change.
