# Changelog

## [Unreleased]

### Changed

- A licence file (MIT).

## [0.2.0] - 2026-12-22

### Added

- Another plugin can keep its keys here. Its server code can see which names exist, read one value by its name and hear when a secret is
  saved or deleted through Pi. It can't change anything.
- Another plugin's page can show the form for one named secret, with the name fixed. It saves to the same list, asks before replacing a
  value, and tells anyone but the owner that only the owner can save it. Studio is the first to use both.

## [0.1.0] - 2026-12-22

### Added

- A Secrets button in the coding app's sidebar and a row in Settings under This Pi, for the owner: the secrets of fnox's profile `pi-roam`
  with their names and what each is for.
- Add, show (30 seconds), copy without showing, change the value or description, and delete after a confirmation.
- Saving checks a private copy of fnox's config before putting it in place, so a failed or cut-off save leaves your other secrets as they
  were. A value is never saved unencrypted.
- A card in the chat and the Inbox when an agent needs a secret: which one, why, a link to where you get it, Save or Decline.
- Agent tools to see the names and to ask for a missing or stopped-working secret. Agents use a secret in a command without seeing it; its
  value shows as `[REDACTED]`.
- "Secrets for agents" switches to turn those tools off for a place.
- Plain messages when fnox is missing or has no config, the keyring is locked, or a value can't be decrypted or saved.
