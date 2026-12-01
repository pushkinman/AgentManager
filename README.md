# AgentManager

A macOS desktop app for running many Claude Code sessions in terminal tabs, and knowing which one needs you.
It matches the documented behaviour of tools like Herdr desktop with its own code and design; it shares no code with Herdr.

## Run it

| Task | Command |
|---|---|
| Install dependencies | `pnpm install && node node_modules/electron/install.js` |
| Develop | `pnpm dev` |
| Build the app | `pnpm package` (result: `dist/mac-arm64/AgentManager.app`) |
| Build a disk image | `pnpm dist` |
| Unit and integration tests | `pnpm test` |
| End-to-end tests | `pnpm build && pnpm test:e2e` |

The build is ad-hoc signed for this Mac. Sharing it with others needs an Apple Developer ID.

## Tabs

Spaces, groups and tabs live in one list in the sidebar (or along the top: Settings → Look).

- **Edit everything at once:** ⌘E, or click the tab's title, for name, color, labels, group, pin and notifications.
- **Rename:** double-click the tab or the title at the top, F2 or right-click. The box starts with the current name, caret at the end. Enter saves, Esc cancels, empty returns to the automatic title.
- **Pin:** right-click or ⇧⌘K. Pinned tabs, then pinned groups, stay in front.
- **Group:** ⌘-click or ⇧-click to select several, then ⌘G. Or drop a tab on the middle of another (near an edge reorders). Click a group to collapse it; right-click for color, pin, move, ungroup, close.
- **Color and label:** right-click, or ⌘L. Filter the list by label, or arrange it by label.

## Status and alerts

Amber ! needs you, red ✕ error, green ✓ finished (until you look), grey spinner working, dot idle.
Only states that want you are colored. **Needs you** at the top of the sidebar lists who is waiting, in any space.

Alerts can be a macOS notification, an in-app message and a sound, per event (Settings → Alerts). The Dock and menu bar show a count.
You are not alerted about the tab you are looking at. ⌘J jumps to the next agent that needs you, ⌘I opens the inbox.

Status comes from the OSC 7501 reports Claude Code (2.1.295+) sends to the terminal. Hooks passed with `claude --settings` add detail
such as the permission being asked for, and allow resume. Your `~/.claude` is untouched unless you turn on
Settings → Claude → "Also track claude typed into plain terminals".

## New tabs

⌘T (or ⌘N, or any + button) opens a terminal. Type `claude` there as usual: alerts, cost, context and resume all work, because
AgentManager's terminals load your own zsh files and then add the reporting hooks to `claude`. Your dotfiles and `~/.claude` are
not changed. (This covers zsh; with another shell, use Settings → Claude.)
⇧⌘T opens a tab already running Claude, and ⇧⌘N starts Claude with a prompt, model, permission mode or worktree.

## Marks: colors, labels, icons and notes

Colors, labels, symbols, icon styles and the rules for them are those of [TabMarks](https://github.com/pushkinman/TabMarks)
(MIT, Anton Pushkin), drawn with its code.

- **⌘L** opens the marks panel. **Mark:** type a few letters and press Enter, or with the box empty use 1–9 for a label, ← → for the
  group, 0 to clear the label and ⌘⌫ to unmark. Shift keeps the panel open. **Tabs:** every marked tab. **Settings:** icon style, symbol and title.
- A tab has one label. A label can bring its own color, which applies unless you picked one by hand.
- **Labels, colors and icons** (from the panel's settings or the palette): edit or add labels, groups, solid and gradient colors, and
  your own pictures as icons.
- **Notes** are in the edit card (⌘E) and the panel, save as you type, and show under the tab's name.

Option works as Meta in terminals, so ⌥P opens Claude's model switcher. Settings → Keys can give it back to typing symbols.

## Your data

Settings → Data shows the save state, backups, export and import.

- **What is kept:** spaces, tabs, panes, groups, colors, icons, labels, notes, queues, presets, snippets, shortcuts, settings, view
  choices, recently closed tabs (⇧⌘T reopens), terminal output, and copies of Claude conversations.
- **How it is saved:** each change is written to a new file, flushed, read back, and swapped in. Nothing that could not be read back
  is accepted. If saving fails you are told at once and it keeps trying.
- **Backups:** every ten minutes while things change, plus before updates, restores and imports. Kept for a year, with a second copy
  in `~/.agentmanager/backups`, and optionally in a folder you choose. A damaged or deleted data folder is restored from the newest good copy.
- **Damage:** a bad value costs only itself, and the original file is kept as `damaged-…`. Data from a newer version is never opened or changed.
- **Conversations:** Claude Code deletes its own after 30 days by default. Copies are kept here and put back when you resume.
- **Export:** one verified file. Import checks it, shows what is inside, and adds to or replaces what you have. Imported files cannot
  start programs with special permissions or send prompts by themselves.
- Files are readable only by you and are not encrypted; use FileVault, and keep exports somewhere private.

## Good to know

- Closing a tab or stopping the service ends what runs in it. Jobs started with `nohup` in the background are left alone.
- Quitting the app leaves agents running in a background service. To stop everything: Settings → Service.
- After a reboot, tabs return and Claude tabs run `claude --resume`.
- Queued prompts are sent after a turn ends. They wait while Claude is asking something or while you are typing.
- Nothing in the app presses Enter on a question Claude is asking. `am send`, the queue and broadcast all refuse.
- Data: `~/Library/Application Support/AgentManager`. Socket: `~/.agentmanager/run`. Worktrees: `~/.agentmanager/worktrees`.
- `am help` lists the command line (alias shown in Settings → Service).

## Layout

`src/shared` model and pure rules · `src/daemon` PTYs, status, persistence, git · `src/main` windows, notifications, tray ·
`src/renderer` interface · `src/cli` the `am` command · `resources` hook scripts · `tests` unit, integration, e2e.

## Updates and releases

Installed apps check this repository's releases at launch and every four hours, download a newer version in the background, and
offer **Restart**. Agents keep running. A release is installed only if its manifest is signed with the release key and the download
matches the signed checksum. Older versions are never installed. The last two are kept in
`~/Library/Application Support/AgentManager/updates/previous`.

**Install on another Apple Silicon Mac**

```bash
curl -fsSL https://raw.githubusercontent.com/pushkinman/AgentManager/main/scripts/install.sh | bash
```

**Ship a new version:** commit your work on `main`, then `pnpm release patch` (or `minor`, `major`). Tests run here, the tag is
pushed, and GitHub tests again, builds, signs and publishes.

- The background service stays on its old version until you restart it (Settings → Updates), so an update never stops an agent.
  If you change the daemon's API incompatibly, bump `PROTOCOL` in `src/shared/protocol.ts`.
- The private key is `~/.agentmanager-release/update-key.pem` and the `UPDATE_SIGNING_KEY` repository secret. Back it up: without
  it, installed apps cannot accept new releases.
- Builds are ad-hoc signed, so macOS may ask again for notification or folder access after an update.
- `tests/e2e/update.spec.ts` runs a real update between two packaged builds (`AM_APP_OLD`, `AM_APP_NEW`).
