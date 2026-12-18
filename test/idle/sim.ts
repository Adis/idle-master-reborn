import type { IdleBackend } from "../../src/idle/backend.ts";
import { abortError, type Clock } from "../../src/idle/clock.ts";
import type { BadgeGame } from "../../src/steam/community/badges.ts";

/**
 * A pretend Steam account. Played games gain hours as virtual time passes, and once a
 * game has 2 hours it drops one card per `dropEveryMs` of play.
 */
export class SimSteam implements IdleBackend, Clock {
  time = 0;
  playing: number[] = [];
  /** Every setGames call, with the time it happened. */
  history: { at: number; appIds: number[] }[] = [];
  maxConcurrent = 0;
  blocked = false;
  scans = 0;
  checks = 0;
  private readonly progress = new Map<number, number>();
  private readonly freeWaiters: (() => void)[] = [];
  /** Called after each sleep, to script events such as being blocked. */
  onTick?: (sim: SimSteam) => void;

  constructor(
    public games: BadgeGame[],
    private readonly dropEveryMs = 20 * 60_000,
  ) {}

  // Clock
  now(): number {
    return this.time;
  }

  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw abortError();
    await Promise.resolve();
    this.advance(ms);
    this.onTick?.(this);
    if (signal?.aborted) throw abortError();
  }

  // Backend
  setGames(appIds: number[]): void {
    this.playing = [...appIds];
    this.history.push({ at: this.time, appIds: [...appIds] });
    this.maxConcurrent = Math.max(this.maxConcurrent, appIds.length);
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  waitUntilFree(signal: AbortSignal): Promise<void> {
    if (!this.blocked) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.freeWaiters.push(resolve);
      signal.addEventListener("abort", () => reject(abortError()), { once: true });
    });
  }

  setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (!blocked) for (const wake of this.freeWaiters.splice(0)) wake();
  }

  // Scanner
  scan = async (): Promise<BadgeGame[]> => {
    this.scans++;
    return this.games.map((g) => ({ ...g }));
  };

  check = async (appId: number) => {
    this.checks++;
    const game = this.games.find((g) => g.appId === appId);
    if (!game) throw new Error(`unknown app ${appId}`);
    return { cardsRemaining: game.cardsRemaining, hoursPlayed: game.hoursPlayed };
  };

  private advance(ms: number): void {
    this.time += ms;
    if (this.blocked) return;
    for (const game of this.games) {
      if (!this.playing.includes(game.appId)) continue;
      game.hoursPlayed += ms / 3_600_000;
      if (game.hoursPlayed < 2 || game.cardsRemaining === 0) continue;
      const total = (this.progress.get(game.appId) ?? 0) + ms;
      const drops = Math.floor(total / this.dropEveryMs);
      this.progress.set(game.appId, total - drops * this.dropEveryMs);
      game.cardsRemaining = Math.max(0, game.cardsRemaining - drops);
    }
  }
}

export function game(appId: number, hoursPlayed: number, cardsRemaining: number): BadgeGame {
  return { appId, name: `Game ${appId}`, hoursPlayed, cardsRemaining };
}
