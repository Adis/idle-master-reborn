# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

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
