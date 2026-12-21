import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Deps } from "../commands/deps.ts";
import { clockTime } from "../commands/idle.ts";
import { openSteamSession, type SteamSessionHandle } from "../commands/steam-session.ts";
import {
  type IdleMode,
  loadSettings,
  type Settings,
  type SortOrder,
  saveSettings,
} from "../config/settings.ts";
import { EngineControl } from "../idle/control.ts";
import { describeDetail, describeEvent } from "../idle/describe.ts";
import { type EngineEvent, runEngine } from "../idle/engine.ts";
import {
  describeAppIds,
  type KnownGame,
  loadKnownGames,
  mergeKnownGames,
  rememberGames,
} from "../idle/known-games.ts";
import { acquireIdleLock, type IdleLock, IdleLockedError } from "../idle/lock.ts";
import type { SkippedGame } from "../idle/skips.ts";
import { isFatal, steamEngineDeps } from "../idle/steam-engine.ts";
import { StatsTracker, type Totals } from "../stats/stats.ts";
import type { BadgeGame } from "../steam/community/badges.ts";
import type { LoginPrompter } from "../steam/session/login.ts";
import { loginWithQr } from "../steam/session/login.ts";
import { deleteSession, loadSession, saveSession } from "../steam/session/store.ts";
import { deviceName, redact } from "../steam/session/token.ts";

export type Phase =
  | "starting"
  /** Signed in (or a saved session exists) but not idling; waits for /start. */
  | "ready"
  | "signed-out"
  | "signing-in"
  | "connecting"
  | "scanning"
  | "idling"
  | "paused"
  | "busy-elsewhere"
  | "done"
  | "stopped"
  | "error";

export interface AppModelOptions {
  /** How another Idle Master names this one when it finds it idling. */
  lockName?: string;
}

export type Tone = "normal" | "good" | "warn" | "error" | "dim" | "accent";

export interface LogLine {
  id: number;
  text: string;
  /** The line in verbose mode, when it differs: full game lists in place of "and N more". */
  verbose?: string;
  /** Shown only in verbose mode, such as each badge page as it loads. */
  verboseOnly?: boolean;
  tone: Tone;
}

export interface IdlingNow {
  how: "together" | "solo" | "whitelist";
  games: BadgeGame[];
  /** Clock time of the next drop check, or null when there is none. */
  nextCheckAt: number | null;
}

/** A QR sign-in in progress. Each interface draws the code its own way. */
export interface SignIn {
  /** What the QR code encodes. */
  qrUrl: string;
  /** Scanned in the Steam app; waiting for the person to approve. */
  scanned: boolean;
}

export interface AppState {
  phase: Phase;
  /** Set while a QR sign-in waits for the Steam app, otherwise null. */
  signIn: SignIn | null;
  account: string | null;
  settings: Settings;
  idling: IdlingNow | null;
  /** Games with drops from the last scan. */
  lastScan: BadgeGame[] | null;
  /** Games the last scan left out, and why. */
  skipped: SkippedGame[];
  /** Every game with cards seen in any scan, for names in lists and the picker. */
  knownGames: KnownGame[];
  dropsLeft: number | null;
  run: Totals;
  allTime: (Totals & { runs: number }) | null;
  log: LogLine[];
  /** Whether the log shows full game lists. Remembered between runs. */
  verbose: boolean;
}

const RUNNING: readonly Phase[] = ["scanning", "idling", "paused", "busy-elsewhere"];

/**
 * Everything the interface shows and does, without React: the Steam session, the engine,
 * statistics and the log. The interface subscribes and renders `state`.
 */
export class AppModel {
  #state: AppState;
  #listeners = new Set<() => void>();
  #nextId = 1;
  #handle: SteamSessionHandle | null = null;
  #control: EngineControl;
  #engine: { stop: AbortController; done: Promise<void> } | null = null;
  #stats: StatsTracker | null = null;
  #login: AbortController | null = null;
  /** Held while the engine runs, so only one Idle Master idles per account. */
  #lock: IdleLock | null = null;
  #lockReleased: Promise<void> = Promise.resolve();
  /** Names this interface in the message another Idle Master shows. */
  readonly lockName: string;

  constructor(
    private readonly deps: Deps,
    settings: Settings,
    options: AppModelOptions = {},
  ) {
    this.lockName = options.lockName ?? "the terminal interface";
    this.#control = new EngineControl(settings);
    this.#state = {
      phase: "starting",
      signIn: null,
      account: null,
      settings,
      idling: null,
      lastScan: null,
      skipped: [],
      knownGames: [],
      dropsLeft: null,
      run: { idledMs: 0, cardsDropped: 0, gamesFinished: 0 },
      allTime: null,
      log: [],
      verbose: false,
    };
  }

  static async create(deps: Deps, options: AppModelOptions = {}): Promise<AppModel> {
    const model = new AppModel(deps, await loadSettings(deps.paths.config), options);
    model.#set({
      knownGames: await loadKnownGames(deps.paths.state),
      verbose: (await loadUiState(deps.paths.state)).verbose,
    });
    return model;
  }

  // Store for useSyncExternalStore.
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getState = (): AppState => this.#state;

  get paths(): Deps["paths"] {
    return this.deps.paths;
  }

  get running(): boolean {
    return RUNNING.includes(this.#state.phase);
  }

  /** Adds a line to the log. `verbose` is a longer one-line version for verbose mode. */
  log(text: string, tone: Tone = "normal", verbose?: string): void {
    this.deps.logFile(verbose ?? text);
    const stamp = clockTime(this.deps.now());
    const lines: LogLine[] = text.split("\n").map((line, i) => ({
      id: this.#nextId++,
      text: i === 0 ? `[${stamp}] ${line}` : line,
      tone,
    }));
    const [first] = lines;
    if (first && verbose !== undefined && verbose !== text) first.verbose = `[${stamp}] ${verbose}`;
    this.#set({ log: [...this.#state.log, ...lines] });
  }

  /** Adds lines only verbose mode shows. The log file always gets them. */
  detail(text: string): void {
    this.deps.logFile(text);
    const stamp = clockTime(this.deps.now());
    const lines: LogLine[] = text.split("\n").map((line, i) => ({
      id: this.#nextId++,
      text: i === 0 ? `[${stamp}] ${line}` : line,
      tone: "dim",
      verboseOnly: true,
    }));
    this.#set({ log: [...this.#state.log, ...lines] });
  }

  /** Switches the log between short and full game lists, and remembers it for next time. */
  async toggleVerbose(): Promise<void> {
    const verbose = !this.#state.verbose;
    this.#set({ verbose });
    this.log(
      verbose
        ? "Verbose on: full game lists and more detail. Press v to turn it off."
        : "Verbose off. Press v for full game lists and more detail.",
      "dim",
    );
    const saved = await loadUiState(this.deps.paths.state);
    await saveUiState(this.deps.paths.state, { ...saved, verbose }).catch(() => {});
  }

  /** Lines without a timestamp, such as tables and help. */
  print(lines: string[], tone: Tone = "normal"): void {
    this.#set({
      log: [...this.#state.log, ...lines.map((text) => ({ id: this.#nextId++, text, tone }))],
    });
  }

  /**
   * Opens the way the last session ended: idling if it was idling at quit, otherwise
   * waiting for /start. The very first open waits for /start.
   */
  async open(): Promise<void> {
    const { idling } = await loadUiState(this.deps.paths.state);
    if (idling) return this.start();
    let saved: Awaited<ReturnType<typeof loadSession>> = null;
    try {
      saved = await loadSession(this.deps.paths.config);
    } catch (error) {
      return this.#fail(error);
    }
    if (!saved) {
      this.#set({ phase: "signed-out" });
      this.log("Not signed in. Type /login to sign in with the Steam mobile app.", "warn");
      return;
    }
    this.#set({ phase: "ready", account: saved.accountName });
    this.log("Type /start to begin idling.");
  }

  /** Connects if needed and starts idling. */
  async start(): Promise<void> {
    if (this.running || this.#state.phase === "connecting") {
      this.log("Already idling.", "dim");
      return;
    }
    if (this.#state.phase === "signing-in") return;
    let saved: Awaited<ReturnType<typeof loadSession>>;
    try {
      saved = await loadSession(this.deps.paths.config);
    } catch (error) {
      return this.#fail(error);
    }
    if (!saved) {
      this.#set({ phase: "signed-out", account: null });
      this.log("Not signed in. Type /login to sign in with the Steam mobile app.", "warn");
      return;
    }

    if (!(await this.#takeLock(saved.accountName))) return;

    if (!this.#handle) {
      this.#set({ phase: "connecting", account: saved.accountName });
      try {
        this.#handle = await openSteamSession(this.deps, saved);
      } catch (error) {
        return this.#fail(error);
      }
      const { connected } = this.#handle.session;
      this.#set({ account: connected.personaName ?? saved.accountName });
      this.log(`Signed in as ${connected.personaName ?? saved.accountName}.`, "good");
    }
    this.#stats ??= await StatsTracker.open(this.deps.paths.state);
    this.#set({ allTime: this.#stats.allTime });

    const stop = new AbortController();
    const handle = this.#handle;
    if (this.#control.paused) this.#control.resume();
    this.#set({ phase: "scanning" });
    this.log(`Idling in ${this.#state.settings.mode} mode.`);
    const done = runEngine(
      this.#state.settings,
      steamEngineDeps(this.deps, handle.session, {
        getSettings: () => this.#control.settings,
        log: (message) => this.log(message, "dim"),
        detail: (message) => this.detail(message),
        emit: (event) => this.#onEvent(event),
        onSkipped: (skipped) => {
          this.#set({ skipped });
          if (skipped.length > 0) {
            this.detail(
              [
                "Left out of this scan:",
                ...skipped.map((g) => `  ${g.name} (${g.appId}): ${g.reason}`),
              ].join("\n"),
            );
          }
        },
        onGames: (games) => {
          rememberGames(this.deps.paths.state, games).then(
            (knownGames) => this.#set({ knownGames }),
            () => this.#set({ knownGames: mergeKnownGames(this.#state.knownGames, games) }),
          );
        },
      }),
      stop.signal,
      this.#control,
    ).then(
      () => {
        if (this.#engine?.stop === stop) {
          this.#engine = null;
          this.#releaseLock();
        }
      },
      (error) => this.#fail(error),
    );
    this.#engine = { stop, done };
  }

  /** Stops idling but stays connected. */
  async stop(): Promise<void> {
    const engine = this.#engine;
    if (!engine) return;
    engine.stop.abort();
    await engine.done;
    this.#engine = null;
    this.#releaseLock();
    await this.#lockReleased;
  }

  pause(): void {
    if (!this.running) {
      this.log("Not idling. Type /start to begin.", "dim");
      return;
    }
    if (!this.#control.pause()) this.log("Already paused. Press p or type /resume.", "dim");
  }

  resume(): void {
    if (!this.running) {
      this.log("Not idling. Type /start to begin.", "dim");
      return;
    }
    if (!this.#control.resume()) this.log("Not paused.", "dim");
  }

  togglePause(): void {
    if (this.#control.paused) this.resume();
    else this.pause();
  }

  skip(): void {
    if (!this.running) {
      this.log("Not idling.", "dim");
      return;
    }
    this.#control.skip();
  }

  /** Saves new settings and applies them to a running engine at once. */
  async updateSettings(change: Partial<Settings>, message: string): Promise<void> {
    const settings = { ...this.#state.settings, ...change };
    await saveSettings(this.deps.paths.config, settings);
    this.#set({ settings });
    this.log(message);
    if (this.#engine) this.#control.update(settings);
    else this.#control.settings = settings;
  }

  /** Saves a list from the picker and says what changed. */
  saveList(list: "blacklist" | "whitelist", ids: number[]): Promise<void> {
    const before = new Set(this.#state.settings[list]);
    const after = new Set(ids);
    const added = ids.filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !after.has(id));
    if (added.length === 0 && removed.length === 0) {
      this.log(`No changes to the ${list}.`, "dim");
      return Promise.resolve();
    }
    const known = this.#state.knownGames;
    const parts = [
      added.length > 0 ? `added ${describeAppIds(added, known)}` : null,
      removed.length > 0 ? `removed ${describeAppIds(removed, known)}` : null,
    ].filter(Boolean);
    return this.updateSettings({ [list]: ids }, `Saved the ${list}: ${parts.join("; ")}.`);
  }

  setMode(mode: IdleMode): Promise<void> {
    return this.updateSettings({ mode }, `Mode set to ${mode}.`);
  }

  setSort(sort: SortOrder): Promise<void> {
    return this.updateSettings({ sort }, `Sort order set to ${sort}.`);
  }

  setMaxGames(maxGames: number): Promise<void> {
    return this.updateSettings({ maxGames }, `Up to ${maxGames} games at once.`);
  }

  /** Signs in with a QR code, shown through `state.signIn`. */
  async login(): Promise<void> {
    if (this.#state.phase === "signing-in") return;
    await this.#signOff();
    const abort = new AbortController();
    this.#login = abort;
    this.#set({ phase: "signing-in" });
    const prompter: LoginPrompter = {
      info: (message) => this.log(message),
      showQr: (qrUrl) => this.#set({ signIn: { qrUrl, scanned: false } }),
      scanned: () => {
        const signIn = this.#state.signIn;
        if (signIn) this.#set({ signIn: { ...signIn, scanned: true } });
      },
      ask: () => Promise.reject(new Error("Use `idle-master login --password` for passwords.")),
    };
    const session = this.deps.createAuthSession(deviceName(this.deps.hostname));
    abort.signal.addEventListener("abort", () => session.cancelLoginAttempt(), { once: true });
    try {
      const result = await loginWithQr(prompter, session);
      if (abort.signal.aborted) return;
      await saveSession(this.deps.paths.config, {
        ...result,
        savedAt: this.deps.now().toISOString(),
      });
      this.log(`Signed in as ${result.accountName}. Session saved.`, "good");
    } catch (error) {
      if (abort.signal.aborted) return;
      this.#set({ phase: "signed-out" });
      this.log(`Sign-in failed: ${redact(messageOf(error))}`, "error");
      return;
    } finally {
      // A cancelled sign-in has already cleaned up, and another may have started since.
      if (this.#login === abort) {
        this.#login = null;
        this.#set({ signIn: null });
      }
    }
    this.#set({ phase: "ready", account: this.#state.account });
    this.log("Type /start to begin idling.");
  }

  /** Stops a QR sign-in that is waiting for the Steam app. */
  async cancelLogin(): Promise<void> {
    const login = this.#login;
    if (!login) return;
    login.abort();
    this.#login = null;
    this.#set({ signIn: null });
    this.log("Sign-in cancelled.", "dim");
    let saved: Awaited<ReturnType<typeof loadSession>> = null;
    try {
      saved = await loadSession(this.deps.paths.config);
    } catch {}
    if (saved) this.#set({ phase: "ready", account: this.#state.account ?? saved.accountName });
    else this.#set({ phase: "signed-out", account: null });
  }

  async logout(): Promise<void> {
    await this.#signOff();
    const deleted = await deleteSession(this.deps.paths.config);
    this.#set({ phase: "signed-out", account: null, idling: null });
    this.log(deleted ? "Signed out. The saved session was deleted." : "Not signed in.");
  }

  /** Stops idling, tells Steam, saves statistics. True if it was connected to Steam. */
  async quit(): Promise<boolean> {
    this.#login?.abort();
    // Paused counts as not idling: the next open waits for /start.
    const idling = this.running && !this.#control.paused;
    await saveUiState(this.deps.paths.state, { idling, verbose: this.#state.verbose }).catch(
      () => {},
    );
    const wasConnected = this.#handle !== null;
    await this.#signOff();
    await this.#stats?.flush();
    return wasConnected;
  }

  async #signOff(): Promise<void> {
    await this.stop();
    const handle = this.#handle;
    this.#handle = null;
    await handle?.close();
    this.#releaseLock();
    await this.#lockReleased;
  }

  #onEvent(event: EngineEvent): void {
    this.#stats?.onEvent(event);
    const now = this.deps.clock.now();
    switch (event.type) {
      case "scanned":
        this.#set({
          lastScan: event.games,
          dropsLeft: event.games.reduce((n, g) => n + g.cardsRemaining, 0),
        });
        break;
      case "idling":
        this.#set({
          phase: this.#control.paused ? "paused" : "idling",
          idling: {
            how: event.how,
            games: event.games,
            nextCheckAt: event.nextCheckMs === null ? null : now + event.nextCheckMs,
          },
        });
        break;
      case "drop":
        this.#set({ dropsLeft: Math.max(0, (this.#state.dropsLeft ?? 0) - event.dropped) });
        break;
      case "paused":
        this.#set({ phase: "busy-elsewhere" });
        break;
      case "user-paused":
        this.#set({ phase: "paused" });
        break;
      case "resumed":
      case "user-resumed":
        this.#set({ phase: "idling" });
        break;
      case "done":
        this.#set({ phase: "done", idling: null, dropsLeft: 0 });
        break;
      case "stopped":
        this.#set({ phase: "stopped", idling: null });
        break;
    }
    if (this.#stats) this.#set({ run: { ...this.#stats.run }, allTime: this.#stats.allTime });
    const line = describeEvent(event);
    const full = describeEvent(event, { verbose: true }) ?? undefined;
    if (line !== null) this.log(line, toneOf(event), full);
    const detail = describeDetail(event);
    if (detail !== null) this.detail(detail);
  }

  /** Takes the idle lock if it isn't held yet. False, with a message, when another has it. */
  async #takeLock(account: string): Promise<boolean> {
    if (this.#lock) return true;
    await this.#lockReleased;
    try {
      this.#lock = await acquireIdleLock(this.deps.paths.state, {
        by: this.lockName,
        now: this.deps.now,
      });
      return true;
    } catch (error) {
      if (!(error instanceof IdleLockedError)) {
        await this.#fail(error);
        return false;
      }
      this.#set({ phase: "ready", account: this.#state.account ?? account, idling: null });
      this.log(error.message, "warn");
      this.log("Type /start to try again once it has stopped.", "dim");
      return false;
    }
  }

  #releaseLock(): void {
    const lock = this.#lock;
    this.#lock = null;
    if (lock) this.#lockReleased = lock.release().catch(() => {});
  }

  async #fail(error: unknown): Promise<void> {
    this.#engine = null;
    this.#releaseLock();
    this.log(redact(messageOf(error)), "error");
    if (isFatal(error) || isSessionRejected(error)) {
      const handle = this.#handle;
      this.#handle = null;
      await handle?.close();
      this.#set({ phase: "signed-out", idling: null });
      this.log("Type /login to sign in again.", "warn");
      return;
    }
    this.#set({ phase: "error", idling: null });
    this.log("Type /start to try again.", "dim");
  }

  #set(change: Partial<AppState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

export const UI_STATE_FILE = "interface.json";

/** What the interface remembers between runs. */
export interface UiState {
  /** Whether it was idling when it quit, so the next open idles again. */
  idling: boolean;
  /** Whether the log shows full game lists. */
  verbose: boolean;
}

export async function loadUiState(stateDir: string): Promise<UiState> {
  try {
    const data = JSON.parse(await readFile(join(stateDir, UI_STATE_FILE), "utf8"));
    return { idling: data?.idling === true, verbose: data?.verbose === true };
  } catch {
    return { idling: false, verbose: false };
  }
}

export async function saveUiState(stateDir: string, state: UiState): Promise<void> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const target = join(stateDir, UI_STATE_FILE);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`);
  await rename(temp, target);
}

function toneOf(event: EngineEvent): Tone {
  switch (event.type) {
    case "drop":
    case "game-done":
    case "done":
      return "good";
    case "paused":
    case "user-paused":
    case "retry":
      return "warn";
    case "skip-unavailable":
      return "dim";
    default:
      return "normal";
  }
}

function isSessionRejected(error: unknown): boolean {
  return error instanceof Error && error.name === "SessionRejectedError";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
