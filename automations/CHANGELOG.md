# Changelog

## [Unreleased]

### Changed

- What the meeting template says about your transcriptions is in `profile.ts`.
- A licence file (MIT).
- Tests and examples use invented names, places and numbers.

## [0.4.0] - 2026-12-22

### Added

- **Calendar**: a week or a month with what ran, what is planned and what triggers started, a line at the time it is now, and each
  failure in red. Press a run to open its session at that run; press a planned one to see what it will do, open it or run it now.
- **Runs**: every run of every automation, the newest first, with filters for how it ended, one automation, what started it and a day.
- The list (**All**) shows how each automation's last 12 runs went. The top of the page says how many failed in the last 24 hours and
  what is next.
- An automation with more than six runs on a day is one line of it, with its newest three failures beside it.
- On a phone or in a narrow window the calendar is a strip of days with a list under it.
- A "Read only" run may use the five tools of Agent health's weekly report, where that plugin gives them.

### Changed

- The page opens beside the sidebar, and so does each automation's own page. Old addresses lead there.
- Runs are kept for 90 days in the log, before it was each automation's newest 500.
- Times show in 24 hours, as in the rest of Pi.

### Fixed

- Refused and ignored calls that the log had dropped no longer come back at a restart.
- A run that waited, or whose delivery took too long, gets its real result right after a restart.

## [0.3.0] - 2026-12-22

### Added

- Every run says how it really ended: done, failed, stopped, or still waiting for a busy session, with how long it took and the first line of
  what came out. Its session tells; when that gets lost, Pi asks the session. An automation's page shows it live.
- Runs lead to their own message in the session, also ones from before.
- Agents see how a run ended (never what came out, which may repeat text from an outside event).
- Runs are kept in a log of their own beside what starts them: going back to 0.2 stays possible.

## [0.2.0] - 2026-12-22

Version 0.1.0 cannot read a schedule that follows this computer's time zone, so do not go back once there is one.

### Added

- Times can follow this computer's time zone, also when it changes while Pi runs or is off: 12:00 stays 12:00 on its clock.
  People and agents can still choose a fixed zone.
- On the day the zone changes, each date and time runs at most once, and one the clock jumped over runs right away (if it
  is within the catch-up hours).
- The editor has a time zone choice, “This computer's” or “A fixed zone”, and says which zone the computer is in, live.
- The import from ohmydsh can make its times follow this computer (on unless turned off).
- Agents see whether an automation follows this computer (`followsComputer`).

### Changed

- New automations follow this computer's time zone, from the templates and from agents. Agents no longer have to give a
  time zone or ask you for yours.
- Automations made before keep the zone they had.
- A missed run now says its time had passed too long ago, not that Pi was off.

## [0.1.0] - 2026-12-21

### Added

- Automations on a schedule (once, repeating, or by a calendar rule), at a webhook's call, and for a new file in a folder,
  in a new session or one woken each time.
- The Automations page, opened from the coding app's sidebar: the list with switches, templates, an editor, preview, run
  now, the list of runs with their sessions, and pause all.
- Webhooks proven by a secret token, a GitHub signature or Standard Webhooks, or none for calls from this computer only.
  The secret is shown once.
- Watched folders with a file name pattern, a quiet time and an optional condition from a JSON file.
- Each automation acts with the rights of whoever set it last. Webhook and file automations start as read only, and event
  content is marked as untrusted.
- Limits on runs an hour and between runs, a time missed while Pi was off runs once, and three failed runs in a row switch
  an automation off.
- Agent tools to make, read, change, switch and run automations, list runs (of one or of all) and preview times.
- Import of ohmydsh's schedules and triggers, all switched off.
- A desktop notification for a run that failed.
