import type { Event, Request } from "../../../src/serve/protocol.ts";

/**
 * How the window reaches the core. In the desktop app it is the sidecar's stdin and
 * stdout; in development, a WebSocket to the dev bridge (scripts/dev.ts).
 */
export interface Transport {
  send(request: Request): void;
  /** Calls `listener` for each event from the core. Returns a function that stops it. */
  listen(listener: (event: Event) => void): () => void;
  /** Calls `listener` when the connection opens or closes. */
  onStatus(listener: (connected: boolean) => void): () => void;
  close(): void;
}

/** Connects to the dev bridge, and reconnects when the bridge restarts. */
export class WebSocketTransport implements Transport {
  #socket: WebSocket | null = null;
  #listeners = new Set<(event: Event) => void>();
  #statusListeners = new Set<(connected: boolean) => void>();
  #closed = false;
  #retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly url: string) {
    this.#connect();
  }

  send(request: Request): void {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(request));
  }

  listen(listener: (event: Event) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onStatus(listener: (connected: boolean) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  close(): void {
    this.#closed = true;
    if (this.#retry) clearTimeout(this.#retry);
    this.#socket?.close();
  }

  #connect(): void {
    const socket = new WebSocket(this.url);
    this.#socket = socket;
    socket.addEventListener("open", () => {
      for (const listener of this.#statusListeners) listener(true);
    });
    socket.addEventListener("message", (message) => {
      if (typeof message.data !== "string") return;
      for (const line of message.data.split("\n")) {
        if (line.trim() === "") continue;
        const event = JSON.parse(line) as Event;
        for (const listener of this.#listeners) listener(event);
      }
    });
    socket.addEventListener("close", () => {
      for (const listener of this.#statusListeners) listener(false);
      if (!this.#closed) this.#retry = setTimeout(() => this.#connect(), 1000);
    });
  }
}
