# Changelog

## [Unreleased]

### Changed

- Your own name and vault folder now sit in one file, `profile.ts`, so you can change them without touching the code. Nothing changes in how it works.
- Tests and examples use invented names, places and numbers.

## [0.1.0]

- Runs of every chat go to Langfuse, also those from before the plugin came.
- Figures and thumbs under an answer.
- The page Agent health.
- Langfuse's own evaluators on trial (`evaluators/setup.ts`).
- The project "Weekly agent report" with an automation for Mondays at 09:00: it reads about 20 runs and writes one report in
  your vault. It starts switched off.
- Keys, passwords in commands, bot tokens, secret web addresses and phone numbers are taken out before a run is kept anywhere.
- Reading earlier chats opens a few at a time and waits while memory is short.
- A run something is added to later (a shortened chat, a failed run that goes on) keeps true totals and your thumb.
- The weekly report can hold no link but to a run, asks you to rate ten runs also in a quiet week, and doesn't tell a right-first-time
  number that the page hides.
- Notes changed with a command don't count as files left unchecked.
- The page looks and works like Pi's other pages: as wide as the screen, with tabs for the week, what went wrong and marking
  answers. It shows each day's runs, how often each trouble came with the way to those runs, and an answer to mark as it was in
  the chat, with Y, N and S on the keyboard.
- Agent health has a button of the same size as the other pages' in the sidebar.
- The plugin, its page and its switch are called Langfuse, not Agent health.
