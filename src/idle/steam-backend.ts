import type { Connected, SteamClient } from "../steam/session/connection.ts";
import type { IdleBackend } from "./backend.ts";
import { abortError, type Clock } from "./clock.ts";

/** Wait between attempts to sign in again after Steam ended the connection. */
export const RECONNECT_DELAY_MS = 2 * 60_000;

export interface SteamBackendOptions {
  clock: Clock;
  /** Signs in again on the same client. */
  reconnect: () => Promise<Connected>;
  /** Called after each successful reconnect, so the new website cookies can be used. */
  onReconnected?: (connected: Connected) => void;
  /** Errors that end idling instead of being retried, such as a rejected session. */
  isFatal?: (error: unknown) => boolean;
  /** Called when a reconnect attempt failed and will be retried. */
  onReconnectFailed?: (error: unknown) => void;
  reconnectDelayMs?: number;
}

/**
 * Idles through steam-user's "games played" message. Steam marks the session as blocked
 * while the account plays on another device; when a game is launched elsewhere Steam may
 * also end this connection (LoggedInElsewhere). Both count as blocked until Steam is free.
 */
export class SteamIdleBackend implements IdleBackend {
  #games: number[] = [];
  #blocked = false;
  #connected = true;
  #changed: (() => void)[] = [];

  constructor(
    private readonly client: SteamClient,
    private readonly options: SteamBackendOptions,
  ) {
    client.on("playingState", (blocked: boolean) => {
      this.#blocked = blocked;
      this.#notify();
    });
    client.on("error", () => this.#lost());
    client.on("disconnected", () => this.#lost());
  }

  setGames(appIds: number[]): void {
    this.#games = [...appIds];
    if (this.#connected) this.client.gamesPlayed(this.#games);
  }

  isBlocked(): boolean {
    return this.#blocked || !this.#connected;
  }

  async waitUntilFree(signal: AbortSignal): Promise<void> {
    const delay = this.options.reconnectDelayMs ?? RECONNECT_DELAY_MS;
    while (this.isBlocked()) {
      if (!this.#connected) {
        await this.options.clock.sleep(delay, signal);
        try {
          const connected = await this.options.reconnect();
          this.#connected = true;
          this.options.onReconnected?.(connected);
        } catch (error) {
          if (this.options.isFatal?.(error)) throw error;
          this.options.onReconnectFailed?.(error);
        }
        continue;
      }
      await this.#nextChange(signal);
    }
  }

  #lost(): void {
    this.#connected = false;
    // A new connection starts unblocked until Steam says otherwise.
    this.#blocked = false;
    this.#notify();
  }

  #notify(): void {
    const waiting = this.#changed;
    this.#changed = [];
    for (const wake of waiting) wake();
  }

  #nextChange(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(abortError());
      const onAbort = () => reject(abortError());
      signal.addEventListener("abort", onAbort, { once: true });
      this.#changed.push(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      });
    });
  }
}
