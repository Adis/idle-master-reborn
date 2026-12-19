import type { IdleMode, Settings, SortOrder } from "../config/settings.ts";
import type { BadgeGame, GameCardStatus } from "../steam/community/badges.ts";
import type { IdleBackend } from "./backend.ts";
import { abortError, type Clock, isAbortError } from "./clock.ts";
import { EngineControl } from "./control.ts";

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
  /** Why this round idles what it does. For verbose mode. */
  | {
      type: "chose";
      mode: Exclude<IdleMode, "whitelist">;
      how: "together" | "solo" | "fast";
      /** The games picked, before the maxGames limit. */
      picked: BadgeGame[];
      /** Games with drops that wait for a later round. */
      waiting: BadgeGame[];
      maxGames: number;
    }
  /** A card page check while one game idles alone. For verbose mode. */
  | { type: "checked"; game: BadgeGame }
  | { type: "drop"; game: BadgeGame; dropped: number }
  | { type: "game-done"; game: BadgeGame }
  /** Steam is busy elsewhere. */
  | { type: "paused" }
  | { type: "resumed" }
  /** Paused or resumed by the user. */
  | { type: "user-paused" }
  | { type: "user-resumed" }
  | { type: "skipped"; game: BadgeGame }
  | { type: "skip-unavailable" }
  | { type: "settings-applied" }
  /** Time in which Steam counted our games. Comes often; meant for statistics. */
  | { type: "idled"; ms: number; games: number }
  | { type: "retry"; error: string; waitMs: number }
  | { type: "done" }
  | { type: "stopped" };

export interface EngineDeps {
  clock: Clock;
  /** 0 ≤ n < 1. */
  random: () => number;
  backend: IdleBackend;
  /** All badge games, without blacklisted ones. The signal aborts page loads on a stop. */
  scan: (signal: AbortSignal) => Promise<BadgeGame[]>;
  check: (appId: number, signal: AbortSignal) => Promise<GameCardStatus>;
  emit: (event: EngineEvent) => void;
  /** Errors for which retrying makes no sense, such as a rejected session. */
  isFatal?: (error: unknown) => boolean;
}

export type EngineResult = "done" | "stopped";

/** A wait ended early because of a skip or a settings change. */
type WaitResult = "elapsed" | "interrupted";

/**
 * Idles until no drops are left (or forever in whitelist mode), or until the signal aborts.
 * Pass a control to pause, skip or change settings while it runs.
 */
export async function runEngine(
  settings: Settings,
  deps: EngineDeps,
  signal: AbortSignal,
  control: EngineControl = new EngineControl(settings),
): Promise<EngineResult> {
  control.settings = settings;
  const engine = new Engine(control, deps, signal);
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
  /** Games skipped by the user; they go last for the rest of the run. */
  private readonly skipped = new Set<number>();
  private playing: number[] = [];
  private retryWait = TIMINGS.retryMin as number;

  constructor(
    private readonly control: EngineControl,
    private readonly deps: EngineDeps,
    private readonly signal: AbortSignal,
  ) {}

  private get settings(): Settings {
    return this.control.settings;
  }

  async run(): Promise<EngineResult> {
    for (;;) {
      this.control.takeChanged();
      if (this.settings.mode === "whitelist") {
        if (this.settings.whitelist.length === 0) {
          this.deps.emit({ type: "done" });
          return "done";
        }
        await this.whitelistRound();
        this.afterInterrupt();
        continue;
      }

      const scanned = (await this.retrying(() => this.deps.scan(this.signal))).filter(
        (g) => g.cardsRemaining > 0,
      );
      const sorted = sortGames(scanned, this.settings.sort);
      const games = [
        ...sorted.filter((g) => !this.skipped.has(g.appId)),
        ...sorted.filter((g) => this.skipped.has(g.appId)),
      ];
      this.deps.emit({ type: "scanned", games });
      for (const game of games) this.noteDrops(game, game.cardsRemaining);
      if (games.length === 0) {
        this.deps.emit({ type: "done" });
        return "done";
      }
      await this.round(this.settings.mode, games);
      this.afterInterrupt();
    }
  }

  /** One step of the chosen mode. The caller rescans after it. */
  private async round(mode: Exclude<IdleMode, "whitelist">, games: BadgeGame[]): Promise<void> {
    const [first] = games as [BadgeGame, ...BadgeGame[]];
    const under = games.filter((g) => g.hoursPlayed < TIMINGS.multiHours);
    const over = games.filter((g) => g.hoursPlayed >= TIMINGS.multiHours);

    const chose = (how: "together" | "solo" | "fast", picked: BadgeGame[]) => {
      const ids = new Set(
        picked.slice(0, how === "solo" ? 1 : this.settings.maxGames).map((g) => g.appId),
      );
      this.deps.emit({
        type: "chose",
        mode,
        how,
        picked,
        waiting: games.filter((g) => !ids.has(g.appId)),
        maxGames: this.settings.maxGames,
      });
    };
    switch (mode) {
      case "solo":
        chose("solo", [first]);
        return this.solo(first);
      case "default":
        if (under.length >= 2) {
          chose("together", under);
          return this.together(under);
        }
        chose("solo", [first]);
        return this.solo(first);
      case "one-then-many":
        if (over[0]) {
          chose("solo", [over[0]]);
          return this.solo(over[0]);
        }
        chose("together", games);
        return this.together(games);
      case "fast":
        if (games.length >= 2) {
          chose("fast", games);
          return this.fast(games);
        }
        chose("solo", [first]);
        return this.solo(first);
    }
  }

  /** A skip that no solo game used, or a settings change, is answered here. */
  private afterInterrupt(): void {
    if (this.control.takeSkip()) this.deps.emit({ type: "skip-unavailable" });
    if (this.control.takeChanged()) this.deps.emit({ type: "settings-applied" });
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

  /** Idles one game until its drops run out, it is skipped, or settings change. */
  private async solo(game: BadgeGame): Promise<void> {
    let current = game;
    this.play([current.appId]);
    for (;;) {
      const wait = current.cardsRemaining === 1 ? TIMINGS.soloLastDropCheck : TIMINGS.soloCheck;
      this.deps.emit({ type: "idling", how: "solo", games: [current], nextCheckMs: wait });
      if ((await this.idleFor(wait)) === "interrupted") {
        if (this.control.takeSkip()) {
          this.skipped.add(current.appId);
          this.deps.emit({ type: "skipped", game: current });
        }
        this.play([]);
        return;
      }
      const status = await this.retrying(() => this.deps.check(current.appId, this.signal));
      current = { ...current, ...status };
      this.deps.emit({ type: "checked", game: current });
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
    if ((await this.idleFor(TIMINGS.fastTogether)) === "interrupted") return;
    this.play([]);
    await this.deps.clock.sleep(TIMINGS.fastGap, this.signal);
    for (const game of batch) {
      this.play([game.appId]);
      if ((await this.idleFor(TIMINGS.fastEach)) === "interrupted") return;
    }
    this.play([]);
  }

  /** Idles the whitelisted app IDs without checking drops, until interrupted. */
  private async whitelistRound(): Promise<void> {
    const ids = this.settings.whitelist.slice(0, this.settings.maxGames);
    const games = ids.map((appId) => ({
      appId,
      name: `App ${appId}`,
      cardsRemaining: 0,
      hoursPlayed: 0,
    }));
    this.play(ids);
    this.deps.emit({ type: "idling", how: "whitelist", games, nextCheckMs: null });
    while ((await this.idleFor(60 * MINUTE)) === "elapsed") {}
  }

  private play(appIds: number[]): void {
    this.playing = appIds;
    this.deps.backend.setGames(appIds);
  }

  /**
   * Waits `ms` of time in which Steam counted our games. Time spent blocked (playing
   * elsewhere) or paused does not count, and the games are sent again afterwards.
   */
  private async idleFor(ms: number): Promise<WaitResult> {
    let left = ms;
    while (left > 0) {
      this.throwIfStopped();
      if (this.control.paused) {
        this.deps.backend.setGames([]);
        this.deps.emit({ type: "user-paused" });
        await this.until(() => !this.control.paused);
        this.deps.backend.setGames(this.playing);
        this.deps.emit({ type: "user-resumed" });
      }
      if (this.deps.backend.isBlocked()) {
        this.deps.emit({ type: "paused" });
        await this.deps.backend.waitUntilFree(this.signal);
        this.deps.backend.setGames(this.playing);
        this.deps.emit({ type: "resumed" });
      }
      if (this.control.interrupted) return "interrupted";
      const step = Math.min(left, TIMINGS.tick);
      const started = this.deps.clock.now();
      await this.sleepUnlessWoken(step);
      const elapsed = Math.min(this.deps.clock.now() - started, left);
      if (!this.deps.backend.isBlocked() && !this.control.paused && elapsed > 0) {
        left -= elapsed;
        if (this.playing.length > 0) {
          this.deps.emit({ type: "idled", ms: elapsed, games: this.playing.length });
        }
      }
    }
    return "elapsed";
  }

  /** Sleeps, but wakes early when the user pauses, skips or changes settings. */
  private async sleepUnlessWoken(ms: number): Promise<void> {
    // A listener added after the stop would never fire, so check first.
    this.throwIfStopped();
    const wake = new AbortController();
    const onStop = () => wake.abort();
    this.signal.addEventListener("abort", onStop, { once: true });
    const removeWaker = this.control.onWake(() => wake.abort());
    try {
      await this.deps.clock.sleep(ms, wake.signal);
    } catch (error) {
      if (this.signal.aborted || !isAbortError(error)) throw error;
    } finally {
      this.signal.removeEventListener("abort", onStop);
      removeWaker();
    }
  }

  /** Waits until `done()` is true, checking after each control change. */
  private async until(done: () => boolean): Promise<void> {
    while (!done()) {
      await new Promise<void>((resolve, reject) => {
        const onStop = () => {
          removeWaker();
          reject(abortError());
        };
        if (this.signal.aborted) return onStop();
        const removeWaker = this.control.onWake(() => {
          this.signal.removeEventListener("abort", onStop);
          removeWaker();
          resolve();
        });
        this.signal.addEventListener("abort", onStop, { once: true });
      });
    }
  }

  /** Retries network work with a growing wait, except for fatal errors and stops. */
  private async retrying<T>(work: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        this.throwIfStopped();
        const result = await work();
        // Page loads that don't watch the signal can finish after a stop; drop their result.
        this.throwIfStopped();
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

  private throwIfStopped(): void {
    if (this.signal.aborted) throw abortError();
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
