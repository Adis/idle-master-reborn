import type { Event, Request } from "../../../src/serve/protocol.ts";
import type { Transport } from "./transport.ts";

/** A line from the core's stdout, numbered by the shell. */
export interface CoreLine {
  seq: number;
  text: string;
}

/** The parts of Tauri's API this uses, passed in so tests can stand in for them. */
export interface TauriApi {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, handler: (event: { payload: T }) => void): Promise<() => void>;
}

/**
 * Talks to the core through the desktop shell, which runs it as a child process. The shell
 * keeps what the core said before the window opened; the window listens, then catches up.
 */
export class TauriTransport implements Transport {
  #listeners = new Set<(event: Event) => void>();
  #statusListeners = new Set<(connected: boolean) => void>();
  #lastSeq = 0;
  #connected = false;
  #unlisten: Promise<(() => void)[]>;

  constructor(private readonly api: TauriApi) {
    this.#unlisten = Promise.all([
      api.listen<CoreLine>("core://line", ({ payload }) => this.#receive(payload)),
      api.listen<boolean>("core://status", ({ payload }) => this.#status(payload)),
    ]);
    void this.#attach();
  }

  send(request: Request): void {
    void this.api.invoke("core_send", { line: JSON.stringify(request) }).catch((error) => {
      this.#emit({ type: "error", error: String(error) });
    });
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
    void this.#unlisten.then((stops) => {
      for (const stop of stops) stop();
    });
  }

  async #attach(): Promise<void> {
    await this.#unlisten;
    const { running, lines } = await this.api.invoke<{ running: boolean; lines: CoreLine[] }>(
      "core_attach",
    );
    if (running) this.#status(true);
    for (const line of lines) this.#receive(line);
  }

  #receive(line: CoreLine): void {
    // The replay and the live events can overlap; each line counts once.
    if (line.seq <= this.#lastSeq) return;
    this.#lastSeq = line.seq;
    if (!this.#connected) this.#status(true);
    let event: Event;
    try {
      event = JSON.parse(line.text) as Event;
    } catch {
      return;
    }
    this.#emit(event);
  }

  #emit(event: Event): void {
    for (const listener of this.#listeners) listener(event);
  }

  #status(connected: boolean): void {
    this.#connected = connected;
    for (const listener of this.#statusListeners) listener(connected);
  }
}

/** True inside the desktop app. */
export function inTauri(): boolean {
  return "__TAURI_INTERNALS__" in window;
}
