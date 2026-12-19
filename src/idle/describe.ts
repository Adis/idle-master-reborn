import type { BadgeGame } from "../steam/community/badges.ts";
import { type EngineEvent, TIMINGS } from "./engine.ts";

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
    case "chose":
    case "checked":
      return null;
  }
}

/**
 * Extra lines for verbose mode only, or null when the event has none. Several lines are
 * joined with newlines.
 */
export function describeDetail(event: EngineEvent): string | null {
  switch (event.type) {
    case "scanned":
      if (event.games.length === 0) return null;
      return [
        "Games with drops, in idle order:",
        ...event.games.map((g) => `  ${gameLine(g)}`),
      ].join("\n");
    case "chose":
      return describeChoice(event);
    case "checked":
      return `Checked ${event.game.name}: ${plural(event.game.cardsRemaining, "drop")} left.`;
    default:
      return null;
  }
}

/** "Dota 2 (570): 3 drops left, 1.2 h played" */
export function gameLine(game: BadgeGame): string {
  return `${game.name} (${game.appId}): ${plural(game.cardsRemaining, "drop")} left, ${game.hoursPlayed.toFixed(1)} h played`;
}

function describeChoice(event: Extract<EngineEvent, { type: "chose" }>): string {
  const hours = `${TIMINGS.multiHours} h`;
  const { picked, waiting, maxGames } = event;
  const first = picked[0]?.name ?? "a game";
  const capped =
    event.how !== "solo" && picked.length > maxGames
      ? ` The first ${maxGames} play now, the most /max allows.`
      : "";
  if (event.how === "solo" && waiting.length === 0) {
    return `Only ${first} has drops left, so it idles alone.`;
  }
  const rest =
    waiting.length === 1
      ? " 1 other game waits its turn."
      : ` ${waiting.length} other games wait their turn.`;
  switch (event.mode) {
    case "solo":
      return `Solo mode: ${first} idles alone, first in the sort order.${rest}`;
    case "default": {
      if (event.how === "solo") {
        return `Fewer than two games are under ${hours} played, so ${first} idles alone, first in the sort order.${rest}`;
      }
      const over = waiting.filter((g) => g.hoursPlayed >= TIMINGS.multiHours).length;
      const after =
        over === 0
          ? ""
          : over === 1
            ? ` Then 1 game with ${hours} or more idles alone.`
            : ` Then ${over} games with ${hours} or more idle one at a time.`;
      return `${plural(picked.length, "game")} under ${hours} played idle together until they reach ${hours}.${capped}${after}`;
    }
    case "one-then-many":
      if (event.how === "solo") {
        return `${first} has ${hours} or more played, so it idles alone first. Games under ${hours} play together after.`;
      }
      return `No game has ${hours} or more played, so all ${plural(picked.length, "game")} idle together.${capped}`;
    case "fast":
      return `Fast mode: ${plural(picked.length, "game")} take turns.${capped}`;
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
