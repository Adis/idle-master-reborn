import type { ServerWebSocket, Subprocess } from "bun";

export interface BridgeOptions {
  /** The core to run; it must speak the serve --stdio protocol. */
  command: string[];
  /** Pages that may connect. Anything else is refused. */
  allowedOrigins: string[];
  port?: number;
}

export interface Bridge {
  port: number;
  /** ws:// address with the token, for the page. */
  url: string;
  close(): Promise<void>;
}

/** Lines replayed to a page that connects late: hello, the latest state and recent log. */
const REPLAY_LOG = 200;

/**
 * Runs one core and relays its stdin and stdout to WebSocket clients. Every client sees
 * every event; a client that connects later gets hello, the last state and recent log
 * lines first. When the core exits, the next client starts a new one.
 */
export function createBridge(options: BridgeOptions): Bridge {
  const token = crypto.randomUUID();
  const clients = new Set<ServerWebSocket<unknown>>();
  let core: Subprocess<"pipe", "pipe", "inherit"> | null = null;
  let hello: string | null = null;
  let state: string | null = null;
  let log: string[] = [];

  const broadcast = (line: string) => {
    for (const client of clients) client.send(line);
  };

  const remember = (line: string) => {
    const type = (JSON.parse(line) as { type: string }).type;
    if (type === "hello") {
      hello = line;
      log = [];
    } else if (type === "state") state = line;
    else if (type === "log") log = [...log, line].slice(-REPLAY_LOG);
  };

  const startCore = () => {
    const child = Bun.spawn(options.command, { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
    core = child;
    hello = state = null;
    log = [];
    void (async () => {
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of child.stdout) {
        buffer += decoder.decode(chunk, { stream: true });
        let end = buffer.indexOf("\n");
        while (end >= 0) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          if (line !== "") {
            remember(line);
            broadcast(line);
          }
          end = buffer.indexOf("\n");
        }
      }
      if (core === child) core = null;
    })();
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port ?? 0,
    fetch(request, srv) {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");
      if (url.searchParams.get("token") !== token)
        return new Response("Forbidden", { status: 403 });
      if (origin === null || !options.allowedOrigins.includes(origin)) {
        return new Response("Forbidden", { status: 403 });
      }
      if (srv.upgrade(request)) return undefined;
      return new Response("Expected a WebSocket", { status: 426 });
    },
    websocket: {
      open(ws) {
        clients.add(ws);
        if (!core) startCore();
        for (const line of [hello, state, ...log]) if (line) ws.send(line);
      },
      message(_ws, message) {
        if (typeof message !== "string" || !core) return;
        core.stdin.write(`${message.replace(/\n/g, " ")}\n`);
        void core.stdin.flush();
      },
      close(ws) {
        clients.delete(ws);
      },
    },
  });

  return {
    port: server.port ?? 0,
    url: `ws://127.0.0.1:${server.port}/?token=${token}`,
    async close() {
      const child = core;
      core = null;
      if (child) {
        // Closing stdin makes the core stop idling, tell Steam and exit.
        await child.stdin.end();
        await child.exited;
      }
      await server.stop(true);
    },
  };
}
