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
bun run tauri dev      # the app window, with the core run from source by Bun
```

### Checks

```sh
bun run typecheck
bun run test
bun run build          # dist/, for the desktop shell
```

Accessibility rules for every screen: control edges at 3:1, a main landmark, named
icon links, menus with roving focus, shortcut hints hidden from screen readers with
`aria-keyshortcuts` on the control, and no ticking text inside a live region.
