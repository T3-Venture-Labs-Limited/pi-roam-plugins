# Changelog

## [Unreleased]

### Changed

- The README says what is built since "remember this", and where the plan for an evening check is.
- Your own vault folder now sits in one file, `profile.ts`, so you can change them without touching the code. Nothing changes in how it works.
- Tests and examples use invented names, places and numbers.
- The README reads like the other plugins' pages again and covers "remember this".

## [0.3.0] - 2026-12-23

### Added

- "Remember that …", "that changed" and "forget that …" in any chat: the agent saves, corrects or forgets a line in the notes at once, and says
  what it saved where. A new line that touches an old one is shown to the agent first, so the old one is replaced instead of contradicted.
- Such changes are on the Timeline as "saved in a chat", with Undo.
- An agent has to name an old line word for word to change it; else it is shown the lines that may be meant.
- Only a message the owner typed in that chat can change the notes. Where "Your notes" is switched off, agents can't save either.

### Fixed

- A chat no longer misses a note for a moment while Obsidian is writing it.
- A dash with nothing behind it is not saved as a line.

## [0.2.0] - 2026-12-22

### Added

- Memory in the sidebar: a page with Wall, Map, Timeline and To settle, for the owner alone.
- Lines can be changed, confirmed ("Still true"), forgotten and added there. A changed line is kept in the note's History.
- Everything can be taken back, also what was changed in Obsidian or by an agent, which shows on the Timeline.
- The questions in the note `To settle` can be answered there; the answer goes into the note it is about.
- A box that finds a line, or tries a message to show which lines an agent would get.
- A link that opens a note in Obsidian.
- Safe writing: earlier versions of a changed note are kept for 30 days, a password or key is not saved, a full note refuses a new line,
  and a line that runs over several lines is left to Obsidian.

## [0.1.0] - 2026-12-22

### Added

- `About me` and the project's "Always" lines from the vault's `Memory` folder are in every chat of the owner.
- Other lines that fit a message are added, picked by Jev. Secrets, email addresses and phone numbers are removed before anything is sent.
- Agents can look up the owner's documents, in the vault and the project's folders: up to four passages with their date, the newest first
  where they contradict. A document's name and folders count in the search.
- Switches "Your notes" and "Your documents" for each place, under "Memory from Obsidian".
- Guests get nothing.
