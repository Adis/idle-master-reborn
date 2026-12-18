import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EngineEvent } from "../idle/engine.ts";

export interface Totals {
  /** Time in which Steam counted at least one of our games. */
  idledMs: number;
  cardsDropped: number;
  gamesFinished: number;
}

export interface StatsFile {
  allTime: Totals & { runs: number };
}

export const STATS_FILE = "stats.json";
/** Idle time is saved at least this often, so a crash loses little. */
const SAVE_EVERY_MS = 5 * 60_000;

const zero = (): Totals => ({ idledMs: 0, cardsDropped: 0, gamesFinished: 0 });

export async function loadStats(stateDir: string): Promise<StatsFile> {
  try {
    const data = JSON.parse(await readFile(join(stateDir, STATS_FILE), "utf8"));
    const all = data?.allTime ?? {};
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
    return {
      allTime: {
        idledMs: num(all.idledMs),
        cardsDropped: num(all.cardsDropped),
        gamesFinished: num(all.gamesFinished),
        runs: num(all.runs),
      },
    };
  } catch (error) {
    // A missing or broken stats file starts from zero; statistics are not worth a crash.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError)) {
      throw error;
    }
    return { allTime: { ...zero(), runs: 0 } };
  }
}

export async function saveStats(stateDir: string, stats: StatsFile): Promise<void> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const target = join(stateDir, STATS_FILE);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(stats, null, 2)}\n`);
  await rename(temp, target);
}

/** Counts one run from engine events and adds it to the saved totals. */
export class StatsTracker {
  readonly run: Totals = zero();
  #saved: StatsFile;
  #unsavedMs = 0;
  #pending: Promise<void> = Promise.resolve();

  constructor(
    private readonly stateDir: string,
    saved: StatsFile,
  ) {
    this.#saved = { allTime: { ...saved.allTime, runs: saved.allTime.runs + 1 } };
  }

  static async open(stateDir: string): Promise<StatsTracker> {
    const tracker = new StatsTracker(stateDir, await loadStats(stateDir));
    tracker.#save();
    return tracker;
  }

  /** The saved totals, without starting a run. */
  static async peek(stateDir: string): Promise<Totals & { runs: number }> {
    return (await loadStats(stateDir)).allTime;
  }

  get allTime(): Totals & { runs: number } {
    const saved = this.#saved.allTime;
    return { ...saved, idledMs: saved.idledMs + this.#unsavedMs };
  }

  onEvent(event: EngineEvent): void {
    switch (event.type) {
      case "idled":
        this.run.idledMs += event.ms;
        this.#unsavedMs += event.ms;
        if (this.#unsavedMs >= SAVE_EVERY_MS) this.#save();
        return;
      case "drop":
        this.run.cardsDropped += event.dropped;
        this.#saved.allTime.cardsDropped += event.dropped;
        this.#save();
        return;
      case "game-done":
        this.run.gamesFinished += 1;
        this.#saved.allTime.gamesFinished += 1;
        this.#save();
        return;
    }
  }

  /** Saves what is left. Await before exiting. */
  async flush(): Promise<void> {
    this.#save();
    await this.#pending;
  }

  #save(): void {
    this.#saved.allTime.idledMs += this.#unsavedMs;
    this.#unsavedMs = 0;
    const snapshot: StatsFile = { allTime: { ...this.#saved.allTime } };
    this.#pending = this.#pending.then(() => saveStats(this.stateDir, snapshot)).catch(() => {});
  }
}

/** "3 h 05 min", "12 min", "40 s". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes === 0) return `${Math.floor(ms / 1000)} s`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export function describeTotals(label: string, totals: Totals): string {
  const cards = `${totals.cardsDropped} card${totals.cardsDropped === 1 ? "" : "s"}`;
  const games = `${totals.gamesFinished} game${totals.gamesFinished === 1 ? "" : "s"} finished`;
  return `${label}: ${formatDuration(totals.idledMs)} idled, ${cards} dropped, ${games}`;
}
