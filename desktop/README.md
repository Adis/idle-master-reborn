# Idle Master desktop window

The desktop app: a web UI in a Tauri shell. It drives the same core as the terminal
interface, through `idle-master serve --stdio` (messages in
[`src/serve/protocol.ts`](../src/serve/protocol.ts)). The shell (`src-tauri/`) runs the
core as a child process and passes its lines to the window; closing the app closes the
core's stdin, so it stops idling and tells Steam before it exits.

## Develop

```sh
bun install            # in the repo root, once
cd desktop
bun install
bun run dev            # then open http://localhost:5173
```

`bun run dev` starts the core and Vite, and joins them with a WebSocket bridge on
127.0.0.1 with a random port and token (`scripts/bridge.ts`). It is for development only
and uses your real Steam session and settings. Stop it with Ctrl+C: the core stops
idling and tells Steam first.

### In the desktop shell

Needs Rust, and on Linux WebKitGTK (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`,
`librsvg2-dev`; see [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/)).

```sh
bun run tauri dev      # builds the core, then opens the app window
bun run tauri build    # installers in src-tauri/target/release/bundle/
```

The app carries the core as a Tauri sidecar: `bun run sidecar` compiles it with
`scripts/build.ts` into `src-tauri/binaries/idle-master-<target triple>`, and both
`tauri dev` and `tauri build` run it first. Installed, the core sits next to the app as
`idle-master`, so the Linux packages also put the `idle-master` command on PATH.

### Tray

Closing the window keeps the app idling in the tray; Quit in the tray menu ends it, and
the core stops idling and tells Steam first. The menu shows what the idler is doing and
offers Pause, Resume or Start idling. Opening the app again shows the window of the one
already running, which also helps on desktops that hide tray icons (GNOME without the
AppIndicator extension).

### This computer

Settings → This computer (only in the app) has Close to tray, Start with the system
(opens in the tray, through `tauri-plugin-autostart`) and Notify on card drops (only while
the window is hidden or in the background). The first and last are kept in `prefs.json`
in the app's config folder; starting with the system is the OS's own setting.

### Installers

The "Desktop installers" workflow builds them on every pull request that touches the app
or the core, and on main: AppImage and .deb on Ubuntu 22.04 (so they run on older glibc),
and an NSIS .exe on Windows. Download them from the run's artifacts. They are unsigned:
Windows SmartScreen warns on first run.

### Checks

```sh
bun run typecheck
bun run test
bun run build          # dist/, for the desktop shell
```

Accessibility rules for every screen: control edges at 3:1, a main landmark, named
icon links, menus with roving focus, shortcut hints hidden from screen readers with
`aria-keyshortcuts` on the control, and no ticking text inside a live region.
