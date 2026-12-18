import type { Deps } from "../commands/deps.ts";
import type { OpenSession } from "../commands/steam-session.ts";
import type { Settings } from "../config/settings.ts";
import type { BadgeGame } from "../steam/community/badges.ts";
import { checkGame, NotSignedInError } from "../steam/community/scanner.ts";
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
    scan: () =>
      web.run(() =>
        scanWithSkips(community, options.getSettings(), privateGames, {
          ...(options.onSkipped ? { onSkipped: options.onSkipped } : {}),
          ...(options.onGames ? { onGames: options.onGames } : {}),
        }),
      ),
    check: (appId) => web.run(() => checkGame(community, appId)),
    emit: options.emit,
    isFatal,
  };
}
