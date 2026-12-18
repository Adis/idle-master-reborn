import type { IdleMode, Settings, SortOrder } from "../config/settings.ts";
import type { BadgeGame, GameCardStatus } from "../steam/community/badges.ts";
import type { IdleBackend } from "./backend.ts";
import { type Clock, isAbortError } from "./clock.ts";

const MINUTE = 60_000;

/** Timers from Idle Master. */
export const TIMINGS = {
  /** Solo game: time between card page checks. */
  soloCheck: 15 * MINUTE,
  /** Solo game with one drop left. */
  soloLastDropCheck: 5 * MINUTE,
  /** Games idled together: time between rescans. */
  multiRescan: 6 * MINUTE,
  /** Fast mode: games together, then each alone. */
  fastTogether: 5 * MINUTE,
  fastEach: 5_000,
  fastGap: 5_000,
  /** Random pause before the next solo game, in ms. */
  nextGameMin: 3_000,
  nextGameMax: 9_000,
  /** Wait after a failed page load, growing to the max. */
  retryMin: MINUTE,
  retryMax: 10 * MINUTE,
  /** Games below this many hours are idled together in default mode. */
  multiHours: 2,
  /** How often a waiting timer checks whether Steam blocked us. */
  tick: 15_000,
} as const;

export type EngineEvent =
  | { type: "scanned"; games: BadgeGame[] }
  | {
      type: "idling";
      how: "together" | "solo" | "whitelist";
      games: BadgeGame[];
      nextCheckMs: number | null;
    }
  | { type: "fast-cycle"; games: BadgeGame[] }
  | { type: "drop"; game: BadgeGame; dropped: number }
  | { type: "game-done"; game: BadgeGame }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "retry"; error: string; waitMs: number }
  | { type: "done" }
  | { type: "stopped" };

export interface EngineDeps {
  clock: Clock;
  /** 0 ≤ n < 1. */
  random: () => number;
  backend: IdleBackend;
  /** All badge games, without blacklisted ones. */
  scan: () => Promise<BadgeGame[]>;
  check: (appId: number) => Promise<GameCardStatus>;
  emit: (event: EngineEvent) => void;
  /** Errors for which retrying makes no sense, such as a rejected session. */
  isFatal?: (error: unknown) => boolean;
}

export type EngineResult = "done" | "stopped";

/** Idles until no drops are left (or forever in whitelist mode), or until the signal aborts. */
export async function runEngine(
  settings: Settings,
  deps: EngineDeps,
  signal: AbortSignal,
): Promise<EngineResult> {
  const engine = new Engine(settings, deps, signal);
  try {
    return await engine.run();
  } catch (error) {
    if (!isAbortError(error)) throw error;
    deps.emit({ type: "stopped" });
    return "stopped";
  } finally {
    deps.backend.setGames([]);
  }
}

class Engine {
  /** Drops last seen per game, to report drops as they happen. */
  private readonly known = new Map<number, number>();
  private playing: number[] = [];
  private retryWait = TIMINGS.retryMin as number;

  constructor(
    private readonly settings: Settings,
    private readonly deps: EngineDeps,
    private readonly signal: AbortSignal,
  ) {}

  async run(): Promise<EngineResult> {
    if (this.settings.mode === "whitelist") return this.runWhitelist();

    for (;;) {
      const games = sortGames(
        (await this.retrying(() => this.deps.scan())).filter((g) => g.cardsRemaining > 0),
        this.settings.sort,
      );
      this.deps.emit({ type: "scanned", games });
      for (const game of games) this.noteDrops(game, game.cardsRemaining);
      if (games.length === 0) {
        this.deps.emit({ type: "done" });
        return "done";
      }
      await this.round(this.settings.mode, games);
    }
  }

  /** One step of the chosen mode. The caller rescans after it. */
  private async round(mode: Exclude<IdleMode, "whitelist">, games: BadgeGame[]): Promise<void> {
    const [first] = games as [BadgeGame, ...BadgeGame[]];
    const under = games.filter((g) => g.hoursPlayed < TIMINGS.multiHours);
    const over = games.filter((g) => g.hoursPlayed >= TIMINGS.multiHours);

    switch (mode) {
      case "solo":
        return this.solo(first);
      case "default":
        return under.length >= 2 ? this.together(under) : this.solo(first);
      case "one-then-many":
        return over[0] ? this.solo(over[0]) : this.together(games);
      case "fast":
        return games.length >= 2 ? this.fast(games) : this.solo(first);
    }
  }

  /** Idles several games at once, then returns so the caller rescans. */
  private async together(games: BadgeGame[]): Promise<void> {
    const batch = games.slice(0, this.settings.maxGames);
    this.play(batch.map((g) => g.appId));
    this.deps.emit({
      type: "idling",
      how: "together",
      games: batch,
      nextCheckMs: TIMINGS.multiRescan,
    });
    await this.idleFor(TIMINGS.multiRescan);
  }

  /** Idles one game until its drops run out. */
  private async solo(game: BadgeGame): Promise<void> {
    let current = game;
    this.play([current.appId]);
    for (;;) {
      const wait = current.cardsRemaining === 1 ? TIMINGS.soloLastDropCheck : TIMINGS.soloCheck;
      this.deps.emit({ type: "idling", how: "solo", games: [current], nextCheckMs: wait });
      await this.idleFor(wait);
      const status = await this.retrying(() => this.deps.check(current.appId));
      current = { ...current, ...status };
      this.noteDrops(current, status.cardsRemaining);
      if (status.cardsRemaining === 0) break;
    }
    this.deps.emit({ type: "game-done", game: current });
    this.play([]);
    const { nextGameMin, nextGameMax } = TIMINGS;
    await this.deps.clock.sleep(
      nextGameMin + this.deps.random() * (nextGameMax - nextGameMin),
      this.signal,
    );
  }

  /** Fast mode: all together for a while, then each alone for a few seconds. */
  private async fast(games: BadgeGame[]): Promise<void> {
    const batch = games.slice(0, this.settings.maxGames);
    this.deps.emit({ type: "fast-cycle", games: batch });
    this.play(batch.map((g) => g.appId));
    this.deps.emit({
      type: "idling",
      how: "together",
      games: batch,
      nextCheckMs: TIMINGS.fastTogether,
    });
    await this.idleFor(TIMINGS.fastTogether);
    this.play([]);
    await this.deps.clock.sleep(TIMINGS.fastGap, this.signal);
    for (const game of batch) {
      this.play([game.appId]);
      await this.idleFor(TIMINGS.fastEach);
    }
    this.play([]);
  }

  /** Idles the whitelisted app IDs without checking drops, until stopped. */
  private async runWhitelist(): Promise<EngineResult> {
    const ids = this.settings.whitelist.slice(0, this.settings.maxGames);
    if (ids.length === 0) {
      this.deps.emit({ type: "done" });
      return "done";
    }
    const games = ids.map((appId) => ({
      appId,
      name: `App ${appId}`,
      cardsRemaining: 0,
      hoursPlayed: 0,
    }));
    this.play(ids);
    this.deps.emit({ type: "idling", how: "whitelist", games, nextCheckMs: null });
    for (;;) await this.idleFor(60 * MINUTE);
  }

  private play(appIds: number[]): void {
    this.playing = appIds;
    this.deps.backend.setGames(appIds);
  }

  /**
   * Waits `ms` of time in which Steam counted our games. Time spent blocked (playing
   * elsewhere) does not count, and the games are sent again when Steam frees us.
   */
  private async idleFor(ms: number): Promise<void> {
    let left = ms;
    while (left > 0) {
      if (this.deps.backend.isBlocked()) {
        this.deps.emit({ type: "paused" });
        await this.deps.backend.waitUntilFree(this.signal);
        this.deps.backend.setGames(this.playing);
        this.deps.emit({ type: "resumed" });
      }
      const step = Math.min(left, TIMINGS.tick);
      await this.deps.clock.sleep(step, this.signal);
      if (!this.deps.backend.isBlocked()) left -= step;
    }
  }

  /** Retries network work with a growing wait, except for fatal errors and stops. */
  private async retrying<T>(work: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        const result = await work();
        this.retryWait = TIMINGS.retryMin;
        return result;
      } catch (error) {
        if (isAbortError(error) || this.deps.isFatal?.(error)) throw error;
        const waitMs = this.retryWait;
        this.retryWait = Math.min(this.retryWait * 2, TIMINGS.retryMax);
        this.deps.emit({
          type: "retry",
          error: error instanceof Error ? error.message : String(error),
          waitMs,
        });
        await this.deps.clock.sleep(waitMs, this.signal);
      }
    }
  }

  private noteDrops(game: BadgeGame, remaining: number): void {
    const before = this.known.get(game.appId);
    this.known.set(game.appId, remaining);
    if (before !== undefined && remaining < before) {
      this.deps.emit({
        type: "drop",
        game: { ...game, cardsRemaining: remaining },
        dropped: before - remaining,
      });
    }
  }
}

export function sortGames(games: BadgeGame[], order: SortOrder): BadgeGame[] {
  const sorted = [...games];
  switch (order) {
    case "steam":
      return sorted;
    case "most-drops":
      return sorted.sort((a, b) => b.cardsRemaining - a.cardsRemaining);
    case "least-hours":
      return sorted.sort((a, b) => a.hoursPlayed - b.hoursPlayed);
    case "most-hours":
      return sorted.sort((a, b) => b.hoursPlayed - a.hoursPlayed);
  }
}
