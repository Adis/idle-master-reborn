import { type IdleMode, loadSettings } from "../config/settings.ts";
import { type EngineEvent, runEngine } from "../idle/engine.ts";
import { SteamIdleBackend } from "../idle/steam-backend.ts";
import { WebSessionKeeper } from "../idle/web-session.ts";
import type { BadgeGame } from "../steam/community/badges.ts";
import { checkGame, NotSignedInError, scanBadges } from "../steam/community/scanner.ts";
import { SessionRejectedError } from "../steam/session/connection.ts";
import { loadSession } from "../steam/session/store.ts";
import type { Deps } from "./deps.ts";
import { withSteamSession } from "./steam-session.ts";

export interface IdleOptions {
  /** Overrides the mode from the settings for this run. */
  mode?: IdleMode;
}

const isFatal = (error: unknown) =>
  error instanceof SessionRejectedError || error instanceof NotSignedInError;

export async function idleCommand(deps: Deps, options: IdleOptions = {}): Promise<number> {
  const saved = await loadSession(deps.paths.config);
  if (!saved) {
    deps.out("Not signed in. Run `idle-master login`.");
    return 1;
  }
  const settings = await loadSettings(deps.paths.config);
  if (options.mode) settings.mode = options.mode;
  if (settings.mode === "whitelist" && settings.whitelist.length === 0) {
    deps.out("The whitelist is empty. Add games with `idle-master whitelist add <appid>`.");
    return 1;
  }

  const log = (message: string) => deps.out(`[${clockTime(deps.now())}] ${message}`);
  const controller = new AbortController();
  const removeInterrupt = deps.onInterrupt(() => {
    log("Stopping… press Ctrl+C again to quit at once.");
    controller.abort();
  });

  try {
    await withSteamSession(deps, saved, async ({ client, community, connected, reconnect }) => {
      log(`Signed in as ${connected.personaName ?? connected.steamId}. Mode: ${settings.mode}.`);
      const web = new WebSessionKeeper(client, community, deps.clock);
      const backend = new SteamIdleBackend(client, {
        clock: deps.clock,
        reconnect,
        isFatal,
        onReconnected: (next) => {
          web.update(next.cookies);
          log("Connected to Steam again.");
        },
        onReconnectFailed: (error) =>
          log(`Could not connect to Steam yet (${messageOf(error)}). Trying again in 2 min.`),
      });
      await runEngine(
        settings,
        {
          clock: deps.clock,
          random: deps.random,
          backend,
          scan: () => web.run(() => scanBadges(community, { skipAppIds: settings.blacklist })),
          check: (appId) => web.run(() => checkGame(community, appId)),
          emit: (event) => log(describeEvent(event)),
          isFatal,
        },
        controller.signal,
      );
    });
  } catch (error) {
    if (error instanceof SessionRejectedError || error instanceof NotSignedInError) {
      log(error.message);
      return 1;
    }
    throw error;
  } finally {
    removeInterrupt();
  }
  return 0;
}

export function describeEvent(event: EngineEvent): string {
  switch (event.type) {
    case "scanned": {
      const drops = event.games.reduce((sum, g) => sum + g.cardsRemaining, 0);
      return `Found ${plural(event.games.length, "game")} with ${plural(drops, "card drop")} left.`;
    }
    case "idling": {
      const next =
        event.nextCheckMs === null ? "" : ` Next check in ${duration(event.nextCheckMs)}.`;
      if (event.how === "whitelist") {
        return `Idling ${plural(event.games.length, "whitelisted app")} until you press Ctrl+C: ${names(event.games)}.`;
      }
      if (event.how === "solo") {
        const [game] = event.games as [BadgeGame];
        return `Idling ${game.name} (${plural(game.cardsRemaining, "drop")} left).${next}`;
      }
      return `Idling ${plural(event.games.length, "game")} together: ${names(event.games)}.${next}`;
    }
    case "fast-cycle":
      return `Fast mode: ${plural(event.games.length, "game")} together for 5 min, then each alone for 5 s.`;
    case "drop":
      return `Card dropped: ${event.game.name} (+${event.dropped}, ${event.game.cardsRemaining} left).`;
    case "game-done":
      return `${event.game.name} has no drops left.`;
    case "paused":
      return "Steam is busy: the account is playing on another device. Paused until it's free.";
    case "resumed":
      return "Steam is free again. Resumed idling.";
    case "retry":
      return `Could not load the Steam pages (${event.error}). Trying again in ${duration(event.waitMs)}.`;
    case "done":
      return "All card drops collected. Nothing left to idle.";
    case "stopped":
      return "Stopped.";
  }
}

function names(games: BadgeGame[], shown = 3): string {
  const list = games
    .slice(0, shown)
    .map((g) => g.name)
    .join(", ");
  return games.length > shown ? `${list} and ${games.length - shown} more` : list;
}

function duration(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function clockTime(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
