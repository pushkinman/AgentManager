<p align="center">
  <img src="docs/icon.png" width="128" height="128" alt="AgentManager icon">
</p>

<h1 align="center">AgentManager</h1>

<p align="center">
  <b>Run many Claude Code sessions side by side, and always know which one needs you.</b><br>
  A free, open-source macOS terminal by Anton Pushkin.
</p>

<p align="center">
  <a href="https://github.com/pushkinman/AgentManager/releases/latest"><img src="https://img.shields.io/github/v/release/pushkinman/AgentManager?label=download&color=3478f6" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/macOS-13%2B-111?logo=apple" alt="macOS 13+">
  <img src="https://img.shields.io/badge/Apple%20Silicon-arm64-30a46c" alt="Apple Silicon">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6b4f9e" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://github.com/pushkinman/AgentManager/releases/latest"><b>⬇ Download the latest version</b></a>
  &nbsp;·&nbsp; <a href="#install">Install</a>
  &nbsp;·&nbsp; <a href="#features">Features</a>
  &nbsp;·&nbsp; <a href="#build-from-source">Build from source</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/media/main-light.png">
    <img src="docs/media/main-dark.png" alt="AgentManager: a sidebar of spaces, groups and tabs with one agent waiting for permission, next to its terminal" width="100%">
  </picture>
</p>

## Why

One Claude Code session is easy to follow. With six, one has been waiting for permission for ten minutes, another finished long ago, and every tab in your terminal is called the same thing.

AgentManager is a **real terminal built around that problem**. Every tab shows whether its agent is working, finished or waiting for you, and why. Tabs can be named, grouped, pinned, colored and labeled so you recognise them at a glance. Agents run in a background service, so closing the window, or updating the app, doesn't stop them.

## Install

Paste this into Terminal. It downloads the [latest release](https://github.com/pushkinman/AgentManager/releases/latest), checks it, and puts it in Applications:

```bash
curl -fsSL https://raw.githubusercontent.com/pushkinman/AgentManager/main/scripts/install.sh | bash
```

<details>
<summary>Prefer the disk image?</summary>

1. Download the **`.dmg`** from the [latest release](https://github.com/pushkinman/AgentManager/releases/latest), open it, and drag **AgentManager** onto **Applications**.
2. AgentManager isn't notarized by Apple (it's a free hobby project), so macOS will warn you the first time. Pick **one** of these:
   - **System Settings:** try to open AgentManager, click **Done**, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to AgentManager.
   - **Terminal:** run this once, then open the app normally:
     ```bash
     xattr -dr com.apple.quarantine /Applications/AgentManager.app
     ```

</details>

Needs an Apple Silicon Mac with macOS 13 Ventura or newer. Agent status needs [Claude Code](https://claude.com/claude-code) 2.1.295 or newer. The app [updates itself](#updates) from then on.

> Prefer not to run an unsigned download? [Build it yourself](#build-from-source).

## How to use

1. **Open a folder** with **⌘O**. It becomes a space in the sidebar.
2. **Press ⌘T** for a terminal and type `claude` as usual, or press **⌥⌘T** for a tab already running Claude.
3. **Press ⌘J** whenever something needs you. It jumps to the right tab, in any space.
4. **Press ⌘E** to name, color, label, group or annotate a tab.

Everything else is in the palette: **⇧⌘P**.

## See it in action

<p align="center">
  <img src="docs/media/attention.gif" alt="Several agents work at once; one asks to run npm test, appears under Needs you, and one click opens it" width="100%">
</p>
<p align="center"><sub>Agents finish and ask for permission in other tabs. <b>Needs you</b> says who is waiting and for what; one click (or ⌘J) takes you there.</sub></p>

## Features

### Know who needs you

- Amber **!** needs you, red **✕** error, green **✓** finished until you look, a spinner while working
- The reason is right there, such as "wants to use Bash: npm test"
- macOS notifications, in-app messages and sounds, each switchable per event; a count in the Dock and menu bar
- No alert for the tab you are already looking at; mute a tab, set quiet hours, skip short turns, or be reminded
- **Mark as unread** (right-click a tab) to come back to it later: it gets a dot and stays in the Inbox until you open it
- **Home** (⇧⌘H): a place to wait while agents work. Every agent across your spaces in columns (needs you, working, finished, idle) with what it is doing and for how long, a box to start another agent without leaving, today's turns, agent time and plan limits, a timeline of what finished or needed you, and recently closed tabs. Nothing on Home counts as watched, so every agent that finishes tells you

<table>
  <tr>
    <td width="50%"><img src="docs/media/inbox.png" alt="Inbox listing one agent that needs you and two that finished"></td>
    <td width="50%"><img src="docs/media/alerts.png" alt="Alert settings: macOS alert, in-app message and sound for each event"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Inbox</b> (⌘I): everything waiting for you</sub></td>
    <td align="center"><sub><b>Alerts</b>: choose how you hear about each event</sub></td>
  </tr>
</table>

### Name, group, pin and annotate

<img src="docs/media/edit.gif" alt="Double-clicking a tab opens its edit card: the name is extended, then a note, a color and a label are added" width="100%">

- **Right-click** a tab for its menu, **double-click** it for its edit card
- **Rename:** right-click a tab and choose Rename, or press F2. The box starts with the current name. Enter saves, Esc cancels, empty brings back the automatic title
- **Names shared with Claude:** renaming a Claude tab names its conversation too, so it shows in Claude's prompt box and `/resume` list. It is typed as `/rename` once Claude is free and you have nothing typed. A `/rename` inside Claude renames the tab
- **Edit card (double-click a tab, or ⌘E):** name, color, emoji, labels, group, pin, alerts, and a note that saves as you type and has its own line under the tab
- **Groups:** select tabs and press ⌘G, or drop one tab on another. They have a name, a color and a combined status, and collapse. A tab can keep its own color inside a group
- **Empty groups:** closing a group's last tab asks whether to delete the group or keep it. A kept group stays, empty, without asking again, until you choose Delete group in its menu. Right-click any group for a new tab in it
- **New tabs** open in the space's own folder, even after you `cd` elsewhere in another tab. Hover New tab to see which
- **Pins:** keep tabs or whole groups in front
- Tabs in the sidebar or along the top, arranged by space, by label or by urgency

### Several at once

<img src="docs/media/select.gif" alt="Command-clicking a group selects its tabs, one more tab is added, and the edit card colors and labels them all" width="100%">

- **⌘-click** tabs, or a group's name for all of its tabs; ⇧-click for a range
- A bar shows how many are selected: **edit** them together, **group** them, send one **prompt** to every agent among them, or **close** them

### Colors, labels and emoji

<img src="docs/media/labels.gif" alt="Pressing Command L, typing a few letters to apply a label, switching category, then coloring the tab in its edit card" width="100%">

- **24 colors** with gradients, or any color of your own, for tabs, groups and spaces
- **23 labels** in 3 categories, each with its emoji and color. Press **⌘L**, type a few letters, press Enter
- Any emoji for a tab
- **Your own labels and categories** in Settings → Labels: create, edit, reorder, merge and delete. A category can allow one label at a time, such as a pull request's status
- Filter or arrange tabs by label; show emoji, text or both

<table>
  <tr>
    <td width="31%"><img src="docs/media/card-light.png" alt="Edit card in the light theme with name, note, color circles, emoji, labels and group"></td>
    <td width="69%"><img src="docs/media/labels-light.png" alt="Labels page in Settings, with categories, labels and emoji"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Edit tab</b> (⌘E)</sub></td>
    <td align="center"><sub><b>Labels</b> in Settings</sub></td>
  </tr>
</table>

### A terminal first

<img src="docs/media/changes-dark.png" alt="A tab split into two panes with the Changes panel showing a git diff" width="100%">

- Splits, zoom, find, clickable links and `file:line`, light and dark themes, adjustable text size
- Your own zsh setup. Typing `claude` yourself works exactly like starting it from the app
- Option shortcuts reach the program, so ⌥P opens Claude's model switcher
- **Changes** (⇧⌘G): a read-only git status and diff beside the terminal
- **Palette** (⇧⌘P) for every command, tab and folder; all shortcuts can be changed

<p align="center"><img src="docs/media/palette.png" alt="Command palette listing tab commands and their shortcuts" width="60%"></p>

### Made for Claude Code

- **Start Claude** (⇧⌘N) with a prompt, model, permission mode or a new git worktree, and save it as a preset
- **Resume** past sessions (⇧⌘R), or fork a conversation into a new tab
- **Queue a prompt** (⇧⌘Return) for when Claude is free
- **Snippets** (⇧⌘S), a turn timer, context used, estimated cost, and your 5-hour and weekly limits when Claude reports them
- A small command line: `am ls`, `new`, `send`, `read`, `wait`, `rename`, `label`, `notify`

AgentManager never answers a permission question for you. The queue, broadcast and `am send` all wait or refuse while Claude is asking.

### Nothing gets lost

<img src="docs/media/reopen.gif" alt="A closed tab comes back with Shift Command T, in its group and with its labels and note" width="100%">

- Quit the app and agents keep running. After a reboot, tabs return and Claude conversations resume
- **⇧⌘T** reopens a closed tab with its name, group, labels and note
- **Archive** (⇧⌘A): every closed tab under the name it had, searchable, with its labels, note, folder and conversation or last output. Restore any of them, or delete them for good. They are deleted automatically after a year, or after the period you choose: a day, a week, a month, 3 or 6 months, or your own
- Every change is written, read back and verified; automatic backups are kept for a year, with a second copy elsewhere
- Claude Code deletes old conversations after 30 days by default. Copies are kept here and put back when you resume
- Export everything to one file, and import it on another Mac

<p align="center"><img src="docs/media/data.png" alt="Data settings: save state, export, import and backups" width="75%"></p>

<sub>All clips and screenshots were recorded with AgentManager itself, using a scripted demo agent and made-up content.</sub>

### Default shortcuts

| Action | Keys |
|---|---|
| Command palette | ⇧⌘P |
| Home · Next agent that needs you · Inbox | ⇧⌘H · ⌘J · ⌘I |
| New tab · running Claude | ⌘T or ⌘N · ⌥⌘T |
| Start Claude with options · Resume | ⇧⌘N · ⇧⌘R |
| Close pane · Reopen closed tab · Archive | ⌘W · ⇧⌘T · ⇧⌘A |
| Edit tab · Rename · Labels | ⌘E · F2 · ⌘L |
| Pin · Group selected tabs | ⇧⌘K · ⌘G |
| Queue a prompt · Snippets | ⇧⌘Return · ⇧⌘S |
| Next · previous tab | ⇧⌘] · ⇧⌘[ |
| Tab 1–9 · Space 1–9 | ⌘1–9 · ⌥⌘1–9 |
| Split right · down | ⌘D · ⇧⌘D |
| Focus pane · Zoom pane | ⌥⌘ arrows · ⌘Return |
| Find · Changes · Sidebar | ⌘F · ⇧⌘G · ⌘B |
| Open folder · Settings | ⌘O · ⌘, |
| Larger · smaller text | ⌘= · ⌘- |

Change any of them in **Settings → Keys**.

## Privacy

- **The app's only network request is its update check**, to this repository's releases on GitHub. There is no account, analytics or telemetry. Programs you run in a tab, Claude Code included, connect on their own as usual.
- Your data stays on your Mac, readable only by your user. It isn't encrypted by the app, so use FileVault and keep exports somewhere private.
- Your dotfiles and `~/.claude/settings.json` are not changed, unless you turn on *Track claude in plain terminals* (for shells other than zsh).
- macOS may ask for **Notifications**, and for access to folders such as Documents when a terminal opens one.

## Updates

AgentManager checks at launch and every four hours, downloads a newer version in the background, and offers **Restart**. Agents keep running. An update is installed only if its signature and checksum match, older versions are never installed, and the last two are kept.

Agents live in a background service that stays on its old version until you choose **Settings → Updates → Restart service…**, so an update never interrupts work. That restart ends what is running in tabs; Claude conversations then resume.

## Build from source

Requires macOS 13+ on Apple Silicon, Node 24 and pnpm 9. Xcode isn't needed.

```bash
git clone https://github.com/pushkinman/AgentManager.git
cd AgentManager
pnpm install
pnpm package      # result: dist/mac-arm64/AgentManager.app
```

| Task | Command |
|---|---|
| Develop | `pnpm dev` |
| Build a disk image | `pnpm dist` |
| Unit and integration tests | `pnpm test` |
| End-to-end tests | `pnpm build && pnpm test:e2e` |
| Re-record the clips on this page (needs ffmpeg) | `pnpm build && pnpm demo` |

<details>
<summary><b>Troubleshooting</b></summary>

**No status for Claude:** check that `claude --version` is 2.1.295 or newer. In shells other than zsh, start Claude with ⌥⌘T, or turn on *Track claude in plain terminals* in **Settings → Claude**.

**No notifications:** allow AgentManager in **System Settings → Notifications**. Builds are ad-hoc signed, so macOS may ask again after an update.

**Option should type symbols:** choose *Symbols* (or *Left only*) in **Settings → Keys → Option key in terminals**.

**Stop everything:** **Settings → Service**. Closing a tab or stopping the service ends what runs in it.

**Where things are:** data in `~/Library/Application Support/AgentManager`, the second copy of backups in `~/.agentmanager/backups`, worktrees in `~/.agentmanager/worktrees`.

</details>

<details>
<summary><b>How your data is kept safe</b></summary>

- **What is kept:** spaces, tabs, panes, groups, colors, emoji, labels, notes, queues, presets, snippets, shortcuts, settings, recently closed tabs, terminal output, and copies of Claude conversations.
- **Saving:** each change goes to a new file, is flushed, read back, and swapped in. If saving fails you are told at once and it keeps trying.
- **Backups:** every ten minutes while things change, plus before updates, restores and imports. A damaged or deleted data folder is restored from the newest good copy. You can add a folder of your own, such as iCloud Drive.
- **Damage:** a bad value costs only itself, and the original file is kept as `damaged-…`. Data from a newer version is never opened or changed.
- **Import:** checks the file, shows what is inside, and adds to or replaces what you have. Imported files cannot start programs with special permissions or send prompts by themselves.

</details>

<details>
<summary><b>How status works</b></summary>

Claude Code reports its state to the terminal with OSC 7501, and AgentManager answers and listens. Hooks passed with `claude --settings` add detail, such as the permission being asked for, and allow resume. The app's zsh wrapper loads your own files and then adds those hooks to a `claude` you type. Nothing is guessed from the text on screen.

</details>

<details>
<summary><b>Code map and releases</b></summary>

| Folder | What's inside |
|---|---|
| `src/shared` | Data model and pure rules: tabs, colors, labels, status, recovery |
| `src/daemon` | Background service: terminals, status, saving, backups, git |
| `src/main` | Windows, notifications, menu bar, updater |
| `src/renderer` | Interface |
| `src/cli` | The `am` command |
| `resources` | Hook scripts, zsh integration, updater script |
| `tests` | Unit, integration and end-to-end tests, and the recorder for this page |

**Ship a version:** commit on `main`, then on the Mac that holds the release key:

```bash
pnpm release patch     # or minor, major; add --dry-run to try it without publishing
```

It clones the code into a temporary folder, runs every test, builds the app, tests that build (including an update from the published version), signs it, and publishes it as a GitHub release. If anything fails, nothing is pushed or published. If the upload itself is interrupted, `pnpm release resume` finishes it. GitHub only hosts the files; nothing is built there. It needs `gh`, signed in, and the key in `~/.agentmanager-release`. Installed apps accept only releases signed with that key. If you change the service's API incompatibly, bump `PROTOCOL` in `src/shared/protocol.ts`.

</details>

## License

[MIT](LICENSE) © 2026 Anton Pushkin. The color and label set, with its emoji, is from [TabMarks](https://github.com/pushkinman/TabMarks) (MIT, Anton Pushkin).

AgentManager is an independent project and isn't affiliated with Anthropic, Apple or Herdr. It was inspired by the documented behaviour of tools like [Herdr](https://herdr.dev/) and shares no code with it.
