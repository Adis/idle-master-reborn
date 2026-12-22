import type { Command, Event, ServeState } from "../../../src/serve/protocol.ts";
import type { LogLine } from "../../../src/ui/app-model.ts";
import type { Transport } from "./transport.ts";

/** Lines kept for the Activity panel. The core's log file has them all. */
const LOG_LIMIT = 200;

export interface CoreView {
  connected: boolean;
  /** Core version, from its hello. */
  version: string | null;
  /** Null until the core sends its first state. */
  state: ServeState | null;
  log: LogLine[];
  /** The last command that failed, for a message. */
  lastError: string | null;
  /** Counts failures, so the same message twice still shows twice. */
  errors: number;
}

/** Holds what the core last said, for useSyncExternalStore, and sends commands to it. */
export class CoreStore {
  #view: CoreView = {
    connected: false,
    version: null,
    state: null,
    log: [],
    lastError: null,
    errors: 0,
  };
  #listeners = new Set<() => void>();
  #nextId = 1;
  #stop: (() => void)[];

  constructor(private readonly transport: Transport) {
    this.#stop = [
      transport.listen((event) => this.#onEvent(event)),
      transport.onStatus((connected) => this.#set({ connected })),
    ];
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getView = (): CoreView => this.#view;

  send(command: Command): void {
    this.transport.send({ ...command, id: this.#nextId++ });
  }

  dispose(): void {
    for (const stop of this.#stop) stop();
    this.transport.close();
  }

  #onEvent(event: Event): void {
    switch (event.type) {
      case "hello":
        // A new core (or the bridge restarted it): start the log over.
        this.#set({ connected: true, version: event.version, log: [] });
        break;
      case "state":
        this.#set({ state: event.state });
        break;
      case "log":
        this.#set({ log: [...this.#view.log, event.line].slice(-LOG_LIMIT) });
        break;
      case "result":
        if (!event.ok) this.#fail(event.error);
        break;
      case "error":
        this.#fail(event.error);
        break;
      case "bye":
        this.#set({ connected: false });
        break;
    }
  }

  #fail(error: string): void {
    this.#set({ lastError: error, errors: this.#view.errors + 1 });
  }

  #set(change: Partial<CoreView>): void {
    this.#view = { ...this.#view, ...change };
    for (const listener of this.#listeners) listener();
  }
}
