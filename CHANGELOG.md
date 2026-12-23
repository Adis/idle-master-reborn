# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [1.1.1] - 2026-12-23

Screen reader fixes for the desktop app. The terminal interface is unchanged.

- Linux: opening Games with the Orca screen reader on no longer crashes the window.
- Linux: Orca now speaks card drops, pause and resume, errors, Undo messages, sign-in steps and a lost connection. Before, it stayed silent.
- Keyboard focus moves to a named place when the button you used disappears, such as after Start idling, Remove or Undo.
- Searching in Games says how many games match, or that none do.
- Activity is read with a pause between the time and the text.
- The README explains how to type in text fields with Orca, which otherwise takes single letters as shortcuts (Orca+Z).

## [1.1.0] - 2026-12-22

### Desktop app (new)

A desktop app for Linux and Windows, next to the terminal interface. It runs the same idler and keeps the same settings, lists and statistics.

- Screens: Now idling (with game art from Steam), Sign in with a QR code, Games (search, filters, sort, blacklist several at once), Lists (blacklist and whitelist), Stats and Settings.
- Undo after blacklisting a game. Warnings when something fails.
- Keeps idling in the tray when you close the window, with Pause, Resume and Quit in the tray menu. Can start with the system, in the tray. Notifies you of card drops while the window is hidden.
- Built to WCAG 2.2 AA: full keyboard use, screen reader names and announcements for drops, and no ticking countdowns read aloud.
- Installers: `idle-master-desktop-<version>-windows-x64-setup.exe`, `-linux-x64.deb` and `-linux-x64.AppImage`. They are not code-signed, so Windows SmartScreen warns on first run. The .deb also puts the `idle-master` command on your PATH.

### Terminal interface

- Verbose mode: press `v` to list every game instead of "and N more", with more detail in the log.
- Long lines wrap instead of being cut off, and the banner stays at the top when the window has room.
- Quitting while Steam pages load stops at once.
- Only one Idle Master idles an account at a time: a second copy, in a terminal or the desktop app, says which one is idling instead of knocking it off Steam.
- `idle-master serve --stdio` runs the idler for another program, with newline-delimited JSON on stdin and stdout. The desktop app uses it.

## [1.0.1] - 2026-12-19

No changes to the program since 1.0.0. This release brings the changelog up to date.

## [1.0.0] - 2026-12-18

The first public release.

- Sign in once with a QR code from the Steam mobile app, or with account name, password and Steam Guard. Only a refresh token is saved, never your password.
- Idle games for trading card drops over the Steam network, with no Steam client needed. Works over SSH and on headless machines.
- Idle Master's modes: default, solo, one-then-many, fast and whitelist, with the original timers. Blacklist and whitelist.
- Pauses while you play on another device and resumes by itself.
- Games you marked private in your Steam library are never idled, unless you turn that off with `/private off` or `skipPrivateGames` in `config.json`. The list is read from Steam on every scan. `games` and `/games` show what was skipped and why.
- Fullscreen terminal interface with a startup banner: live status with a countdown, `/commands` with Tab completion, `p` pause, `s` skip, `q` quit (always confirmed; `qq` quits quickly). It reopens idling or waiting, the way you left it.
- Blacklist and whitelist picker in the interface (`/blacklist`, `/whitelist`): tick games by name, filter by typing. `add` and `remove` take game names as well as app IDs, and lists show names.
- Plain commands for scripts and servers: `idle`, `games`, `whoami`, `stats`, `blacklist`, `whitelist`, `config`.
- Statistics: time idled, cards dropped, games finished.
- A log file in the state folder, rotated at 1 MB, with tokens and cookies removed.
- Binaries for Linux x64, Linux arm64 and Windows x64.
