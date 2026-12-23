# Changelog

## [Unreleased]

- A test can no longer write into your own notes. On 22 December one did: it added a line to that day's note. A test checks this now.

### Changed

- Your own name, vault folder and emergency numbers now sit in one file, `profile.ts`, so you can change them without touching the code. Nothing changes in how it works.
- A licence file (MIT).
- Tests and examples use invented names, places and numbers.

## [0.1.0] - 2026-12-22

First version.

- A Journal page for the owner of the Pi, made in the Personal folder, with two tabs: Today and Board. Your notes stay in `Journal/` in your
  Obsidian vault, one file a day.
- Today: a morning (how you arrive, a story, a question, one promise, habits, or just the promise) and an evening (how the promise went, what
  got in the way, a line about the day, habits, a short exercise with a timer). A day lasts until 04:00. A missed promise is asked about the
  next morning, and an unfinished check-in is offered again.
- What you type is kept while you go: on the server, and in the browser when there is no connection. Another device goes on where you were;
  when both wrote, both stay. A slow line or a lost reply does not make your own earlier words count as another device's.
- Writing to a note only adds or replaces the journal's own lines and ticks habits. A change made in Obsidian at the same moment stays.
- Board: 30 days of habits, your promises and how they went, and what your notes show, with numbers.
- Reminders by the computer's clock, as a notification and a mark in the sidebar.
- A Journal button at the top of the sidebar while the sidebar shows chats only.
- Stories and exercises from two lists in your vault.
- The guide, which you can switch off: a private chat that reads your recent notes, picks the day's story, answers what you write and looks
  back on the week on Sunday. It can only hand in its result, which is checked against your lists and notes.
- Settings under the cog: reminder times, notifications, the guide and its model.
