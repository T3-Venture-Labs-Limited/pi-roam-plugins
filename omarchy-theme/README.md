# Omarchy theme

Pi Roam wears your desktop's theme. Switch your Omarchy theme and every open Pi page changes with it.

<p align="center">
  <img alt="Pi Roam 1.10 or newer" src="https://img.shields.io/badge/Pi%20Roam-1.10%2B-2447D6?style=flat-square">
  <img alt="Node 26.15.1 or newer" src="https://img.shields.io/badge/Node-26.15.1%2B-339933?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square">
  <img alt="For Omarchy" src="https://img.shields.io/badge/for-Omarchy-9ECE6A?style=flat-square">
  <img alt="No setup" src="https://img.shields.io/badge/setup-none-8A8F98?style=flat-square">
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#install">Install</a> ·
  <a href="#where-it-applies">Where it applies</a> ·
  <a href="../README.md">All plugins</a>
</p>

<p align="center">
  <a href="../docs/media/omarchy-theme.mp4"><img src="../docs/media/omarchy-theme.gif" alt="Omarchy theme: Pi Roam changing colours as the desktop theme is switched" width="100%"></a>
</p>

<p align="center"><sub>Recorded on a clean demo profile with fictional data and a scripted demo model. <a href="../docs/media/omarchy-theme.mp4">Watch the short clip</a>.</sub></p>

## Highlights

<table>
<tr>
<td width="33%" valign="top">
<h3>Follows you live</h3>
Change the desktop theme the way you always do; the open page follows.
</td>
<td width="33%" valign="top">
<h3>Stays readable</h3>
A colour too faint for text, a button or a border is moved until there is enough contrast.
</td>
<td width="33%" valign="top">
<h3>No flash</h3>
The browser remembers the last theme, so the next page starts in it straight away.
</td>
</tr>
</table>

[Omarchy](https://omarchy.org) is a Linux desktop. Background, text, buttons, links, borders, code, people's names and charts all take its colours; Pi's logo keeps its own.

<p align="center"><img src="../docs/media/omarchy-theme.png" alt="Pi Roam in an Omarchy theme" width="100%"></p>

## Install

```sh
git clone https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins
pi-roam plugin install "$PWD/pi-roam-plugins/omarchy-theme"
```

Needs Pi Roam 1.10+, Node 26.15.1+ and Omarchy on the machine Pi runs on. Without Omarchy, Pi keeps its own colours. There is nothing to set up, and no keys.

## Where it applies

Each person chooses under Preferences, Appearance, **Omarchy colours**:

| Choice | Effect |
| --- | --- |
| **This computer** (default) | Only when the page is opened at `localhost`, a `127.x.x.x` address or `[::1]`. A phone or another computer keeps Pi's own colours. |
| **Everywhere** | On all your devices. |
| **Off** | Pi's own colours. |

Light or dark comes from the theme's background colour; your own Theme setting comes back when the Omarchy colours are off.

**Omarchy styling** defaults to **Colours only**. Choose **Full** to also use the theme’s panel colours where contrast allows, its shell and terminal fonts and its window rounding (up to 16px). Missing settings leave Pi’s defaults in place. Fonts must be available to the browser.

Full reads the generated `shell.toml`, `hyprland.lua` and `unpacked/fontconfig.conf` as text. The page receives only colours, simple font names and a corner radius. No Lua runs and no font files are served.

## Good to know

- It only reads Omarchy's theme folder and never writes there. It adds no agent tools.
- A red, yellow or green that is not really that colour (some themes use an amber "green") is replaced by a plain one, so a warning still looks like one.
- It follows theme switches. A hand edit of `colors.toml` inside the current theme may not be noticed until the next switch.
- Turning the plugin off brings Pi's own look back.

## Reference

<details>
<summary><b>How it works</b></summary>
<br>

1. The server reads `theme/colors.toml` in Omarchy's current-theme folder and watches that folder. It reads again shortly after a change.
2. It reduces the file to twelve base colours (plus optional details in Full) and sends them to each open page. Without a readable background and foreground colour, it
   sends none and Pi keeps its own colours. Other missing colours get a fallback.
3. The page builds Pi's colour set from them and puts it over Pi's own.
4. The browser remembers the last result, so the next page starts in those colours straight away instead of flashing Pi's own.

```mermaid
flowchart LR
  T[Omarchy colors.toml] -->|watched| S[Server: base colours]
  S --> P[Page: full colour set, made readable]
  P --> B[(Browser memory for next start)]
```

Readability comes before fidelity. A theme colour that is too faint for text, a button or a border is moved towards black or white until
there is enough contrast. A red, yellow or green that is not really that colour (some themes use an amber "green") is replaced by a plain
one, so a warning still looks like a warning.

### Main files

| File | What it does |
| --- | --- |
| `plugin.json`, `plugin.ts` | The plugin's name, `superdao.omarchy-theme`, and version. |
| `contract.ts` | The colours the server sends and the person's choice. |
| `server.ts` | Serves the colours to signed-in people and adds the first-paint script. |
| `watch.ts` | Finds and watches the theme folder. |
| `omarchy.ts` | Reads `colors.toml` as Omarchy does, with its short names and fallbacks. |
| `color.ts` | Mixing, contrast and hue. |
| `tokens.ts` | Turns the base colours into Pi's page colours. |
| `hold.tsx` | Puts the colours on the page and takes them off. |
| `remembered.ts` | Keeps the last theme in the browser and draws it before the page appears. |
| `web.tsx`, `messages.ts` | The setting and its texts. |

`color.ts`, `omarchy.ts` and `watch.ts` come from ohmydsh's theme package, changed for Pi (see `NOTICE` and `LICENSE`, MIT).

### Where data is kept

- The person's choice: in Pi, as a preference.
- The last drawn colours: in the browser's local storage.

The plugin calls no outside service and needs no keys.

</details>

<details>
<summary><b>Environment variables</b></summary>
<br>

| Name | What it does |
| --- | --- |
| `SUPERDAO_OMARCHY_DIR` | Reads another folder instead of Omarchy's (used for tests). |
| `XDG_STATE_HOME` | Used to find Omarchy's folder, `$XDG_STATE_HOME/omarchy/current`; without it, `~/.local/state/omarchy/current`. |

</details>

<details>
<summary><b>Develop and test</b></summary>
<br>

Run `npm install` once at the root of the repository (it also copies the installed Pi Roam). Then:

```sh
cd omarchy-theme
export PATH=$PWD/../node_modules/.bin:$PATH
npm run format   # tidy the code
npm run check    # types, lint and the plugin check
npm test         # colour tests
```

The tests check that text and buttons stay readable for a few built-in example palettes and for every Omarchy theme installed on the
machine that runs them.

</details>

---

[Changelog](CHANGELOG.md) · MIT: [licence](LICENSE), [notice](NOTICE)
