# Idle Master Reborn

Idle your Steam games on Linux or Windows so their trading cards drop, without the Steam desktop client. Use the desktop app, or the terminal interface on its own, over SSH or on a server.

This is a port of [Idle Master Extended](https://github.com/jonas-med-ett-s/idle_master_extended) by Jonas Nilson, which is itself a fork of [Idle Master](https://github.com/jshackles/idle_master) by jshackles. Both are Windows apps and no longer maintained.

## How it works

- You sign in once by scanning a QR code with the Steam mobile app. The app keeps a refresh token, never your password.
- It reads your badge pages to find games with card drops left.
- It tells the Steam network you are playing those games, the same way the Steam client does, so you don't need the client running. It works over SSH, in tmux and on headless servers.
- It keeps the original's idling modes: one game at a time, many at once for games under 2 hours, and fast mode.
- If you start playing a game on another device, it pauses and resumes when you stop.

## Install

Download the file for your system from the [latest release](https://github.com/Adis/idle-master-reborn/releases/latest). Its Downloads table splits the files in two: **terminal only**, or the **desktop app**. You only need one.

### Terminal only

One file with everything it needs; there is nothing else to install. Pick this for servers, SSH, or if you just prefer the terminal.

**Linux** (`idle-master-<version>-linux-x64`, or `-linux-arm64` for a Raspberry Pi 4/5 or other 64-bit ARM machine):

```sh
mkdir -p ~/.local/bin
mv ~/Downloads/idle-master-*-linux-x64 ~/.local/bin/idle-master
chmod +x ~/.local/bin/idle-master
idle-master --version
```

If `idle-master` is not found, add `~/.local/bin` to your `PATH`.

**Windows** (`idle-master-<version>-windows-x64.exe`): put it in a folder of your choice, rename it to `idle-master.exe` if you like, and run it from Windows Terminal or PowerShell. Windows SmartScreen may warn the first time, because the file isn't code-signed: choose "More info", then "Run anyway". The old `cmd.exe` console can draw the sign-in QR code badly; Windows Terminal is recommended.

### Desktop app

A window and a tray icon, running the same idler as the terminal interface.

- **Windows:** run `idle-master-desktop-<version>-windows-x64-setup.exe`. It installs for your user only, with no admin rights. SmartScreen may warn, because the installer isn't code-signed: choose "More info", then "Run anyway".
- **Debian, Ubuntu and similar:** `sudo apt install ./idle-master-desktop-<version>-linux-x64.deb`. This also puts the `idle-master` terminal command on your PATH.
- **Other Linux:** make `idle-master-desktop-<version>-linux-x64.AppImage` executable (`chmod +x`) and run it.

Sign in with the QR code it shows. Closing the window keeps idling in the tray; quit from the tray menu, or turn that off under Settings, This computer. On GNOME, tray icons need the AppIndicator extension; without it, open the app again to bring its window back.

The app and the terminal interface share the same session, settings, lists and statistics. Only one of them idles at a time.

**Screen readers on Linux:** with Orca 46, letters typed in the desktop app's search fields can act as Orca's jump keys instead. Press Orca+Z to turn those keys off, then leave the field and come back to it.

**Check the download** (optional): the release has a `SHA256SUMS` file. On Linux, run `sha256sum -c SHA256SUMS --ignore-missing` in the download folder. On Windows, compare the output of `Get-FileHash idle-master-*.exe` with the line in the file.

## First run

```sh
idle-master login     # scan the QR code with the Steam mobile app (Steam Guard, then the QR icon)
idle-master           # open the interface, then type /start
```

That's it. The next time you open `idle-master`, it carries on the way you left it.

## The interface

Run `idle-master` with no command in a terminal. It takes over the whole terminal until you quit, then gives your previous screen back. The first time, type `/start` to begin idling. After that it opens the way you left it: if it was idling when you quit, it starts idling again; if not, it waits for `/start`.

- Events appear in the log at the top. PgUp and PgDn scroll it, End jumps back to the newest line.
- The box at the bottom shows what is idling, a countdown to the next drop check, and the drops left.
- Type `/` to see the commands, and press Tab to complete them: `/start`, `/pause`, `/resume`, `/skip`, `/mode <mode>`, `/sort <order>`, `/max <n>`, `/blacklist`, `/whitelist`, `/private on|off`, `/verbose`, `/games`, `/stats`, `/settings`, `/login`, `/logout`, `/help`, `/quit`.
- `/blacklist` or `/whitelist` on its own opens a picker with every game seen in a scan: arrow keys move, Space ticks a game, typing filters by name, Enter saves and Esc cancels. Private games that are already skipped are shown greyed out. In the whitelist picker you can also type an app ID that isn't listed. `/blacklist add Dota 2` works with names too, and Tab completes them.
- When the input line is empty, `p` pauses or resumes, `s` skips the current game, `v` switches verbose mode, and `q` quits.
- Verbose mode shows more in the log:
  - every game in lines like "Idling 30 games together: …", instead of the first three and "and 27 more";
  - each badge page as it loads, every game the scan found with its drops left and hours played, and the games it left out and why (private or blacklisted);
  - why the idle mode picked the games it idles, for example which play together until 2 hours;
  - the result of every drop check, even when nothing dropped;
  - each failed page load and its reason, not only the final failure.

  Switching it changes what is already in the log too, and it is remembered the next time you open `idle-master`. The log file always gets all of it.
- Quitting (`q`, `/quit` or Ctrl+C) always asks first: press `y` or `q` to quit (so `qq` quits quickly), or `n` or Esc to stay. Then it tells Steam you stopped playing.
- `/login` signs in with a QR code. To sign in with a password, use `idle-master login --password` outside the interface.

Changes you make to the mode, sort order and limits are saved and take effect at once.

## Idling modes

| Mode            | What it does                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `default`       | Games under 2 hours run together (up to 30) until they pass 2 hours. Then games idle one at a time. |
| `solo`          | Always one game at a time.                                                                          |
| `one-then-many` | Games already past 2 hours go first, one at a time. Then the rest run together.                     |
| `fast`          | All games run together for 5 minutes, then each runs alone for 5 seconds, and the cycle repeats.    |
| `whitelist`     | Idles only the app IDs on the whitelist, with no drop checks, until you stop it.                    |

A solo game is rechecked every 15 minutes (5 when one drop is left), games running together every 6 minutes.

## Commands

```sh
idle-master login              # sign in with a QR code
idle-master login --password   # or with account name, password and Steam Guard
idle-master whoami             # show the account and check the connection
idle-master games [--all]      # games with drops left (--all: every game with cards)
idle-master idle [--mode fast] # idle without the interface, until every card has dropped
idle-master blacklist add 570  # never idle this game; a name works too (also: remove, list)
idle-master whitelist add 440  # games for whitelist mode (also: remove, list)
idle-master config             # show the settings and where they are kept
idle-master stats              # time idled and cards dropped, all time
idle-master logout             # delete the saved session
idle-master --paths            # where settings, statistics and the log are kept
```

`idle` prints one line per event and stops cleanly on Ctrl+C, so it suits scripts and servers.

`idle-master serve --stdio` is for apps that drive Idle Master, such as the coming desktop app. It reads JSON commands on stdin and writes the state and log as JSON on stdout, one object per line, and stops when stdin closes. The messages are in [src/serve/protocol.ts](src/serve/protocol.ts).

Games you marked private in your Steam library are skipped, like blacklisted ones. The list is read from Steam on every scan, so a game you make private stops being idled at the next check. To idle them anyway, type `/private off` in the interface or set `"skipPrivateGames": false` in `config.json`. `games` lists what was skipped and why.

## Running on a server

To idle on a headless Linux machine and keep going after reboots, run `idle-master idle` as a systemd user service. Sign in once with `idle-master login`, then follow the steps at the top of [packaging/idle-master.service](packaging/idle-master.service). Logs go to `journalctl --user -u idle-master` and to the log file.

## Where files live

| System  | Settings and session                            | Statistics and logs                                 |
| ------- | ----------------------------------------------- | --------------------------------------------------- |
| Linux   | `~/.config/idle-master` (or `$XDG_CONFIG_HOME`) | `~/.local/state/idle-master` (or `$XDG_STATE_HOME`) |
| Windows | `%APPDATA%\idle-master`                         | `%LOCALAPPDATA%\idle-master`                        |

- `session.json`: the saved sign-in, readable only by your user account. It holds a refresh token that Steam accepts for about 200 days, never your password.
- `config.json`: settings. You can edit it: `mode`, `sort` (`steam`, `most-drops`, `least-hours`, `most-hours`), `maxGames` (1 to 32), `blacklist`, `whitelist`, `skipPrivateGames` (`true` by default).
- `games.json`: names of the games seen in scans, for the lists and the picker. `stats.json`: statistics. `interface.json`: whether the interface was idling when it quit. `idle.lock`: there only while something idles, so two copies of Idle Master can't idle the same account at once.
- `idle-master.log`: what happened, with timestamps. It rotates at 1 MB and keeps one old file. Tokens and cookies are removed from it.

## Troubleshooting

- **The QR code doesn't scan.** Make the terminal window bigger or the font smaller, use Windows Terminal on Windows, or sign in with `idle-master login --password`.
- **"Steam rejected the saved session".** The sign-in expired or was revoked. Run `idle-master login` again.
- **"Waiting: the account is playing on another device".** Steam only counts one playing session. Idling resumes by itself when you stop playing elsewhere.
- **"Already idling in another Idle Master".** Another copy is idling this account, such as the interface in another terminal. Stop it there first. Two at once would knock each other off Steam. If that copy crashed, the lock is cleared by itself.
- **No drops for a game under 2 hours.** In `default` mode, games under 2 hours idle together until they pass 2 hours; drops come after that. This is how Steam's card drops work for most games.
- **Something else.** Run `idle-master whoami`, and attach the log file (see `idle-master --paths`) when you report a problem. For badge page problems, `idle-master games --save-pages ./pages` saves the raw pages; they contain your profile name and avatar, so check them before sharing.

## Uninstall

1. `idle-master logout` deletes the saved session.
2. In your Steam account settings, under Authorized devices, remove "Idle Master on <your computer's name>".
3. Delete the binary and the two folders listed under [Where files live](#where-files-live).
4. For the desktop app: uninstall "Idle Master" from Windows' Installed apps, or `sudo apt remove idle-master` on Debian and Ubuntu, or delete the AppImage. Its own settings are in `io.github.adis.idlemaster` in your config folder (`%APPDATA%` on Windows, `~/.config` on Linux).

## Use at your own risk

Idling games is a grey area under Valve's terms. Tools like this have been used for years, but use it at your own risk.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for building from source, tests and releases. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

GPL-2.0, the same as Idle Master Extended. See [LICENSE](LICENSE).
