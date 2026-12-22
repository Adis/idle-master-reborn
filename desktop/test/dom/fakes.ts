import type { Event, Request, ServeState } from "../../../src/serve/protocol.ts";
import type { BadgeGame } from "../../../src/steam/community/badges.ts";
import type { LogLine } from "../../../src/ui/app-model.ts";
import type { Transport } from "../../src/core/transport.ts";

export class FakeTransport implements Transport {
  sent: Request[] = [];
  #listeners = new Set<(event: Event) => void>();
  #status = new Set<(connected: boolean) => void>();

  send(request: Request): void {
    this.sent.push(request);
  }
  listen(listener: (event: Event) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  onStatus(listener: (connected: boolean) => void): () => void {
    this.#status.add(listener);
    return () => this.#status.delete(listener);
  }
  close(): void {}

  emit(event: Event): void {
    for (const listener of this.#listeners) listener(event);
  }
  connect(): void {
    for (const listener of this.#status) listener(true);
  }
  /** The commands sent, without ids. */
  commands(): unknown[] {
    return this.sent.map(({ id: _id, ...command }) => command);
  }
}

export const game = (
  appId: number,
  name: string,
  cardsRemaining = 3,
  hoursPlayed = 1,
): BadgeGame => ({
  appId,
  name,
  cardsRemaining,
  hoursPlayed,
});

export const HOLLOW = game(10, "Hollow Lantern", 3, 1.3);
export const STARFALL = game(20, "Starfall Tactics", 4, 0.6);
export const HARBOR = game(30, "Paper Harbor", 3, 3.4);

export function state(change: Partial<ServeState> = {}): ServeState {
  return {
    phase: "ready",
    signIn: null,
    account: "adis_test",
    settings: {
      mode: "default",
      blacklist: [],
      whitelist: [],
      sort: "steam",
      maxGames: 30,
      skipPrivateGames: true,
    },
    idling: null,
    lastScan: null,
    skipped: [],
    knownGames: [],
    dropsLeft: null,
    run: { idledMs: 0, cardsDropped: 0, gamesFinished: 0 },
    allTime: null,
    verbose: false,
    ...change,
  };
}

export function idlingState(change: Partial<ServeState> = {}): ServeState {
  return state({
    phase: "idling",
    idling: { how: "together", games: [HOLLOW, STARFALL], nextCheckAt: Date.now() + 252_000 },
    lastScan: [HOLLOW, STARFALL, HARBOR],
    dropsLeft: 10,
    run: { idledMs: 8_040_000, cardsDropped: 7, gamesFinished: 1 },
    ...change,
  });
}

let nextLogId = 1;
export const logLine = (
  text: string,
  tone: LogLine["tone"] = "normal",
  extra: Partial<LogLine> = {},
): LogLine => ({
  id: nextLogId++,
  text: `[14:02:11] ${text}`,
  tone,
  ...extra,
});
