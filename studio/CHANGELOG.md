## [Unreleased]

### Changed

- README redone as a project page with pictures and a short demo.
- Tests use invented names and places.

## [0.2.0] - 2026-12-22

### Added

- Your subscriptions: Grok (pictures, edits, video, speech) and ChatGPT (pictures and edits, from Plus) through Pi's own sign-ins.
  The settings say how each stands, and what a plan includes is tried before anything that costs.
- Voice: a text read aloud, on its own page, by the agents' `make`, and in the Gallery and chats with a player.
- Agents ask for a video from a text with `kind`, name a file wherever a picture or video is expected, and use Studio's styles.
- The agents' `organise`: bring files into the gallery, and mark, rate, name, tag, group, delete and restore. `gallery` shows and saves
  what it finds, lists what can be restored, and says what was spent.

### Changed

- Agents are told to use Studio first for pictures, video and speech.
- In a chat, what was made shows large, whole and centred, with its buttons right under it; several pictures stand in even rows, and a video
  has its player. What an agent only looks at no longer shows.
- One picture's page: the picture and its buttons are one centred block, and in a narrow pane its details come below.
- Media are filed by where Studio is open: beside a chat under that chat, from the sidebar under none. A pick in the menu holds until it is
  opened again.
- Studio has its own button in the sidebar and opens beside the sidebar, no longer in place of it. Its old addresses go on to the same page
  or picture.
- Its page uses Pi's own controls, colours, corners and text sizes. On a phone every page has its name and every button is 44 px.
- An empty page shows the prompt box, examples as plain rows and your latest work.

### Fixed

- The pane beside a chat is as high as its room; it grew as long as the whole Gallery and loaded all of it.
- A key or a sign-in added in the settings or in Secrets counts at once in the model list; it needed a reload of the page.
- A model that several services offer is listed for each one with a key, so that you choose who makes it.
- Replicate's FLUX 3, Krea 3, Veo 3.1 and Kling 4 follow its current settings; they were refused.
- A picture that is edited or repainted keeps its shape; the model's default (a square) no longer squashes it. A repaint stays in the marked
  area, and its light meets the picture's.
- Marking, tagging and deleting no longer fail on pictures from before Studio's last start. A change the agents make to several items now
  happens for all of them or for none.
- A newly built engine runs as soon as the plugin is applied.
- Hiding Studio's second row in the sidebar could hide the project around it.

### Removed

- Studio's own keys: they are in the Secrets plugin, which Studio now needs. Keys in the server's environment are no longer used.

## [0.1.0] - 2026-12-22

### Added

- ohmydsh's Studio 0.2.1 as a Pi Roam plugin: Image, Video, Edit, Enhance, Restyle and the Gallery, as an app, a view
  and a pane beside a session.
- The agents' tools `make`, `models`, `job` and `gallery`, with the pictures in the conversation and the files saved into the
  session's folder. A slow job's end wakes the session that asked.
- Pictures that agents make with other tools are collected into the gallery, with a switch in Settings.
- Keys for OpenRouter, Replicate, Google, OpenAI, xAI and OpenAI-compatible services in Pi's vault, or from the server's
  environment; ComfyUI workflows.
- Only Editors of the Pi and people given a role on Studio can use it.
- Clips go into a HyperFrames project and renders come back, when HyperFrames is installed.
- Import of ohmydsh's Studio library.
