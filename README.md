# Idle Master Reborn

Idle your Steam games from the terminal on Linux or Windows so their trading cards drop, without the Steam desktop client.

This is a Linux port of [Idle Master Extended](https://github.com/jonas-med-ett-s/idle_master_extended) by Jonas Nilson, which is itself a fork of [Idle Master](https://github.com/jshackles/idle_master) by jshackles. Both are Windows apps and no longer maintained.

> **Status:** early development. You can sign in and idle your games for card drops, in an interactive terminal interface or from a plain command line. See the roadmap below.

## How it works

- You sign in once by scanning a QR code with the Steam mobile app. The app keeps a refresh token, never your password.
- It reads your badge pages to find games with card drops left.
- It tells the Steam network you are playing those games, the same way the Steam client does, so you don't need the client running. It works over SSH and in tmux.
- It keeps the original's idling modes: one game at a time, many at once for games under 2 hours, and fast mode.
- If you start playing a game on another device, it pauses and resumes when you stop.

## Signing in

```sh
idle-master login              # scan the QR code with the Steam mobile app
idle-master login --password   # or use account name, password and Steam Guard
idle-master whoami             # show the account and check the connection
idle-master logout             # delete the saved session
```

The session is saved in `session.json`, readable only by your user account:

| System  | Settings and session                            | Statistics and logs                                 |
| ------- | ----------------------------------------------- | --------------------------------------------------- |
| Linux   | `~/.config/idle-master` (or `$XDG_CONFIG_HOME`) | `~/.local/state/idle-master` (or `$XDG_STATE_HOME`) |
| Windows | `%APPDATA%\idle-master`                         | `%LOCALAPPDATA%\idle-master`                        |

`idle-master --paths` prints the folders it uses. It holds a refresh token that Steam accepts for about 200 days, never your password. Steam lists the app under Authorized devices as "Idle Master on <hostname>", where you can revoke it.

## Games with card drops

```sh
idle-master games                       # games with drops left, their hours and drop counts
idle-master games --all                 # also games with no drops left
idle-master games --save-pages ./pages  # also save the raw badge pages
```

`--save-pages` is for reporting parsing problems. The saved pages contain your profile name and avatar, so check them before sharing.

## The interface

Run `idle-master` with no command in a terminal. The first time, type `/start` to begin idling. After that it opens the way you left it: if it was idling when you quit, it starts idling again; if not, it waits for `/start`.

- Events scroll by as they happen. The box at the bottom shows what is idling, a countdown to the next drop check, and the drops left.
- Type `/` to see the commands, and press Tab to complete them: `/pause`, `/resume`, `/skip`, `/mode <mode>`, `/sort <order>`, `/max <n>`, `/blacklist`, `/whitelist`, `/games`, `/stats`, `/settings`, `/login`, `/logout`, `/help`, `/quit`.
- When the input line is empty, `p` pauses or resumes, `s` skips the current game, and `q` quits.
- Quitting (`q`, `/quit` or Ctrl+C) always asks first. Then it tells Steam you stopped playing.
- `/login` signs in with a QR code. To sign in with a password, use `idle-master login --password` outside the interface.

Changes you make to the mode, sort order and limits are saved to `config.json` and take effect at once.

## Idling

```sh
idle-master idle                  # idle until every card has dropped; Ctrl+C stops
idle-master idle --mode fast      # use another mode for this run
idle-master blacklist add 570     # never idle this app ID (also: remove, list)
idle-master whitelist add 440     # app IDs for whitelist mode (also: remove, list)
idle-master config                # show the settings and where they are kept
idle-master stats                 # time idled and cards dropped, all time
```

| Mode            | What it does                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `default`       | Games under 2 hours run together (up to 30) until they pass 2 hours. Then games idle one at a time. |
| `solo`          | Always one game at a time.                                                                          |
| `one-then-many` | Games already past 2 hours go first, one at a time. Then the rest run together.                     |
| `fast`          | All games run together for 5 minutes, then each runs alone for 5 seconds, and the cycle repeats.    |
| `whitelist`     | Idles only the app IDs on the whitelist, with no drop checks, until you stop it.                    |

A solo game is rechecked every 15 minutes (5 when one drop is left), games running together every 6 minutes. If you start a game on another device, idling pauses and resumes by itself when you stop.

Settings live in `config.json` in the config folder. Edit it to change `mode`, `sort` (`steam`, `most-drops`, `least-hours`, `most-hours`) or `maxGames` (1 to 32).

## Roadmap

1. Repo skeleton, tooling and CI (done)
2. Steam sign-in and saved session (done)
3. Windows build (done)
4. Badge scanner (done)
5. Idle engine (done)
6. Terminal interface (this milestone)
7. Packaging and release binaries

## Windows

Use `idle-master-windows-x64.exe` from a Windows Terminal or PowerShell window. Windows Terminal is recommended: the old `cmd.exe` console can draw the sign-in QR code badly. If the QR code doesn't scan, use `login --password` instead.

## Building from source

You need [Bun](https://bun.sh) (the version in `.bun-version`).

```sh
bun install
bun run dev -- --help      # run from source
bun test                   # run the tests
bun run build              # build a single binary at dist/idle-master
```

`bun run build:linux-x64`, `bun run build:linux-arm64` and `bun run build:windows-x64` build for a specific system. Windows binaries cross-compile from Linux. `scripts/build.ts` drives the build and inlines a few files that dependencies would otherwise read from `node_modules` at runtime. The binaries include the Bun runtime, so they need nothing else installed and are about 110 MB.

## Use at your own risk

Idling games is a grey area under Valve's terms. Tools like this have been used for years, but use it at your own risk.

## License

GPL-2.0, the same as Idle Master Extended. See [LICENSE](LICENSE).
