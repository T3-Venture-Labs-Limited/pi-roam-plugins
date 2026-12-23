# Changelog

## [Unreleased]

### Changed

- Your own accounts, addresses, folders and names now sit in one file, `profile.ts`, so you can change them without touching the code. Nothing changes in how it works.
- A licence file (MIT).
- Tests and examples use invented names, places and numbers.

## [0.4.1] - 2026-12-22

### Fixed

- A Content page that was open during the update to 0.4.0 stopped with an error.

## [0.4.0] - 2026-12-22

### Added

- Content has four tabs: To review, Drafts, Scheduled (the next one first) and Rejected. Drafts and Scheduled show everything that is in
  Typefully, also what was not made here. Typefully is looked at again each time you come back to the page.
- A post that exists only in Typefully can be opened to read its words.
- The Inbox learns. From what you say at Reject, and from what you really sent instead of a suggestion, it writes short lessons that the
  next suggestions follow.
- "What it learned", under the cog: change, add or take out lessons, and see how many suggestions you used unchanged.

### Changed

- Reject asks "What should be different?" and takes your own words. "Too long" and "Wrong tone" are still there.
- Content's list of earlier ideas is replaced by the tabs.
- One agent works on all that a check found, also when "Check now" is still looking.

### Fixed

- The Feedback log names the platforms a post is really for.

## [0.3.0] - 2026-12-22

### Added

- Content: a page for your own X and LinkedIn and one for the company's, with three post ideas a day. You approve, edit or reject them; an
  approved one gets its picture and becomes a draft in Typefully.
- The logs of each side are written for you, and a rule learned from your words shows on the page with "Take it out".
- Settings for Content: on or off, the time, weekdays only, and what writes the ideas.
- A long list of people a mail goes to is shown in short, with all of them at a press.
- A new suggestion beside text you typed yourself is offered with "Use the new one", never put in its place.

### Changed

- The plugin is called "Inbox and Content".
- A very long message is cut with a note saying so, and the drafting agent gets both its start and its end.

### Fixed

- Two quick presses put one person away, not two.
- Text you typed is kept: it is shown when a conversation leaves the list, and comes back with Undo.
- Undo opens the conversation you took back.
- A conversation you left with "No reply" is under Skipped and says so.
- A reply that is too long stays whole and cannot be saved, and a rejected suggestion cannot be saved while a new one is being written.
- A reminder in the same mail conversation makes no second Todoist task.
- Better keyboard use: the list is one stop for Tab, and Enter on a line goes to the reply box.
- The filter also counts in the folded groups, and the page says when every place is switched off.
- Hiding the old page's row can no longer hide the project around it.

## [0.2.1] - 2026-12-22

### Added

- Both Inboxes have a button at the top of the sidebar while it shows chats only. Before, they were nowhere to be seen then.

## [0.2.0] - 2026-12-22

### Added

- Two Inboxes, in the folder Personal and the company's folder, in place of the one page "Needs you". What you had decided is kept.
- A filter by channel, and by mailbox.
- People who write to the company's mailbox or its Instagram account get a suggestion too.

### Changed

- A new page: tabs Reply, To do and Skipped, the list on the left, one conversation with its suggested reply on the right, and the next one
  opens by itself.
- Much lighter: a list holds one line for each person, and a conversation is read when it opens.
- Removed: chats that ask or finished, Pi Roam's requests, the agents' tool for questions, and quick replies together. What the page kept
  of your chats is deleted.

### Fixed

- A mail you have a suggestion for stays among the replies when they write again.
- A press that finishes late no longer takes you away from the conversation you moved on to.

## [0.1.0] - 2026-12-22

### Added

- The page "Needs you": chats that ask, failed or finished, Pi Roam's requests, answers, snooze, Seen and Undo.
- Agents can put a question on the page.
- People who wait in Gmail and Beeper, with drafts by the model you pick, saved as drafts you send yourself.
- Mail that needs an action goes to Todoist, at a press or by itself.
- A startup entry that starts Pi Roam when you log in.
