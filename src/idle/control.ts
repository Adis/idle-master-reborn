import type { Settings } from "../config/settings.ts";

/**
 * Lets a user steer a running engine: pause, resume, skip the current game, and change
 * settings. The engine reacts within moments, because every change wakes its timers.
 */
export class EngineControl {
  #paused = false;
  #skip = false;
  #changed = false;
  #wakers = new Set<() => void>();

  constructor(public settings: Settings) {}

  get paused(): boolean {
    return this.#paused;
  }

  /** Stops telling Steam we play, until resume(). Returns false if already paused. */
  pause(): boolean {
    if (this.#paused) return false;
    this.#paused = true;
    this.#wake();
    return true;
  }

  resume(): boolean {
    if (!this.#paused) return false;
    this.#paused = false;
    this.#wake();
    return true;
  }

  /** Moves the current solo game to the end of the queue for this run. */
  skip(): void {
    this.#skip = true;
    this.#wake();
  }

  /** New settings take effect at once: the engine rescans and starts over. */
  update(settings: Settings): void {
    this.settings = settings;
    this.#changed = true;
    this.#wake();
  }

  /** True once per skip() call. */
  takeSkip(): boolean {
    const skip = this.#skip;
    this.#skip = false;
    return skip;
  }

  /** True once per update() call. */
  takeChanged(): boolean {
    const changed = this.#changed;
    this.#changed = false;
    return changed;
  }

  get interrupted(): boolean {
    return this.#skip || this.#changed;
  }

  /** Calls `wake` on the next change. Returns a function that removes it. */
  onWake(wake: () => void): () => void {
    this.#wakers.add(wake);
    return () => this.#wakers.delete(wake);
  }

  #wake(): void {
    for (const wake of [...this.#wakers]) wake();
  }
}
