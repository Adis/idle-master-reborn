import type { Deps } from "../commands/deps.ts";
import type { OpenSession } from "../commands/steam-session.ts";
import type { Settings } from "../config/settings.ts";
import type { BadgeGame } from "../steam/community/badges.ts";
import { type AttemptFailure, checkGame, NotSignedInError } from "../steam/community/scanner.ts";
import { SessionRejectedError } from "../steam/session/connection.ts";
import type { EngineDeps, EngineEvent } from "./engine.ts";
import { PrivateGames, type SkippedGame, scanWithSkips } from "./skips.ts";
import { SteamIdleBackend } from "./steam-backend.ts";
import { WebSessionKeeper } from "./web-session.ts";

/** Errors that end idling: the session is gone, so retrying can't help. */
export const isFatal = (error: unknown): boolean =>
  error instanceof SessionRejectedError || error instanceof NotSignedInError;

export interface SteamEngineOptions {
  /** Read on every scan, so blacklist changes apply at the next scan. */
  getSettings: () => Settings;
  emit: (event: EngineEvent) => void;
  /** For connection news that isn't an engine event. */
  log: (message: string) => void;
  /** For lines only verbose mode shows: page loads and failed attempts. */
  detail?: (message: string) => void;
  /** Games each scan left out, and why. */
  onSkipped?: (games: SkippedGame[]) => void;
  /** Every game with cards each scan found, skipped ones included. */
  onGames?: (games: BadgeGame[]) => void;
}

/** Wires the engine to a live Steam session: games played, badge pages, reconnects. */
export function steamEngineDeps(
  deps: Pick<Deps, "clock" | "random">,
  session: OpenSession,
  options: SteamEngineOptions,
): EngineDeps {
  const { client, community, reconnect } = session;
  const detail = options.detail ?? (() => {});
  const pageNews = {
    onPage: (page: number, pageCount: number) =>
      detail(
        pageCount > 1 && page > 1
          ? `Reading badge page ${page} of ${pageCount}…`
          : "Reading badge page 1…",
      ),
    onAttemptFailed: (failure: AttemptFailure) =>
      detail(
        `Could not load ${pageName(failure.path)} (attempt ${failure.attempt} of ${failure.attempts}): ${failure.error}. Trying again in ${Math.round(failure.retryInMs / 1000)} s.`,
      ),
  };
  const web = new WebSessionKeeper(client, community, deps.clock);
  const privateGames = new PrivateGames(community, options.log);
  const backend = new SteamIdleBackend(client, {
    clock: deps.clock,
    reconnect,
    isFatal,
    onReconnected: (next) => {
      web.update(next.cookies);
      options.log("Connected to Steam again.");
    },
    onReconnectFailed: (error) =>
      options.log(
        `Could not connect to Steam yet (${error instanceof Error ? error.message : String(error)}). Trying again in 2 min.`,
      ),
  });
  return {
    clock: deps.clock,
    random: deps.random,
    backend,
    scan: (signal) =>
      web.run(() =>
        scanWithSkips(community, options.getSettings(), privateGames, {
          ...(options.onSkipped ? { onSkipped: options.onSkipped } : {}),
          ...(options.onGames ? { onGames: options.onGames } : {}),
          ...pageNews,
          signal,
        }),
      ),
    check: (appId, signal) =>
      web.run(() =>
        checkGame(community, appId, { onAttemptFailed: pageNews.onAttemptFailed, signal }),
      ),
    emit: options.emit,
    isFatal,
  };
}

/** "badge page 2" or "the card page of app 570", for a profile path. */
function pageName(path: string): string {
  const badges = /^\/badges\/\?p=(\d+)/.exec(path);
  if (badges) return `badge page ${badges[1]}`;
  const cards = /^\/gamecards\/(\d+)/.exec(path);
  if (cards) return `the card page of app ${cards[1]}`;
  return path;
}
