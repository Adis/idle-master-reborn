import type { BadgeGame } from "../steam/community/badges.ts";
import type { EngineEvent } from "./engine.ts";

export interface DescribeOptions {
  /** List every game instead of the first three and "and N more". */
  verbose?: boolean;
}

/** One log line for an event, or null for events that are not logged. */
export function describeEvent(event: EngineEvent, options: DescribeOptions = {}): string | null {
  const names = (games: BadgeGame[]) => gameNames(games, options.verbose ? games.length : 3);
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
    case "user-paused":
      return "Paused. Steam no longer shows you in game.";
    case "user-resumed":
      return "Resumed.";
    case "skipped":
      return `Skipped ${event.game.name}. It goes last for this run.`;
    case "skip-unavailable":
      return "Skip only works while one game idles alone.";
    case "settings-applied":
      return "Settings changed. Starting over with them.";
    case "idled":
      return null;
  }
}

function gameNames(games: BadgeGame[], shown: number): string {
  const list = games
    .slice(0, shown)
    .map((g) => g.name)
    .join(", ");
  return games.length > shown ? `${list} and ${games.length - shown} more` : list;
}

export function duration(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
