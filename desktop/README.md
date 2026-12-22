# Idle Master desktop window

The web UI for the coming desktop app. It drives the same core as the terminal interface,
through `idle-master serve --stdio` (messages in [`src/serve/protocol.ts`](../src/serve/protocol.ts)).
The desktop shell (Tauri) comes later; until then the window runs in a browser.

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

```sh
bun run typecheck
bun run test
bun run build          # dist/, for the desktop shell
```

Accessibility rules for every screen: control edges at 3:1, a main landmark, named
icon links, menus with roving focus, shortcut hints hidden from screen readers with
`aria-keyshortcuts` on the control, and no ticking text inside a live region.
