import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isAppId, parseAppId } from "../config/settings.ts";
import type { BadgeGame } from "../steam/community/badges.ts";

/**
 * Games with trading cards seen in earlier scans, kept in the state folder so lists and
 * the picker can show names without asking Steam.
 */
export const KNOWN_GAMES_FILE = "games.json";

export type KnownGame = BadgeGame;

export async function loadKnownGames(stateDir: string): Promise<KnownGame[]> {
  try {
    const data = JSON.parse(await readFile(join(stateDir, KNOWN_GAMES_FILE), "utf8"));
    const games: unknown = data?.games;
    if (!Array.isArray(games)) return [];
    return games.filter(isKnownGame);
  } catch {
    return [];
  }
}

export async function saveKnownGames(stateDir: string, games: KnownGame[]): Promise<void> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const target = join(stateDir, KNOWN_GAMES_FILE);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify({ games }, null, 2)}\n`);
  await rename(temp, target);
}

/** Newer scans win; games no longer on the badge pages keep their last values. */
export function mergeKnownGames(old: KnownGame[], fresh: KnownGame[]): KnownGame[] {
  const byId = new Map(old.map((g) => [g.appId, g]));
  for (const game of fresh) byId.set(game.appId, game);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Adds a scan's games to the saved list and returns the whole list. */
export async function rememberGames(stateDir: string, fresh: KnownGame[]): Promise<KnownGame[]> {
  const merged = mergeKnownGames(await loadKnownGames(stateDir), fresh);
  await saveKnownGames(stateDir, merged);
  return merged;
}

/** "Dota 2 (570), 440": names where known. */
export function describeAppIds(ids: readonly number[], known: readonly KnownGame[]): string {
  const names = new Map(known.map((g) => [g.appId, g.name]));
  return ids.map((id) => (names.has(id) ? `${names.get(id)} (${id})` : String(id))).join(", ");
}

/** Lowercase letters and digits only, so "halflife" finds "Half-Life 2". */
export function searchKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export type GameMatch =
  { kind: "one"; game: KnownGame } | { kind: "many"; games: KnownGame[] } | { kind: "none" };

/** Finds a game by name: an exact name first, then a unique start, then a unique part. */
export function findGame(query: string, candidates: readonly KnownGame[]): GameMatch {
  const key = searchKey(query);
  if (key === "") return { kind: "none" };
  for (const test of [
    (name: string) => name === key,
    (name: string) => name.startsWith(key),
    (name: string) => name.includes(key),
  ]) {
    const found = candidates.filter((g) => test(searchKey(g.name)));
    if (found.length === 1 && found[0]) return { kind: "one", game: found[0] };
    if (found.length > 1) return { kind: "many", games: found };
  }
  return { kind: "none" };
}

/**
 * What `add` or `remove` was given: app IDs, or one game name (which can have spaces).
 * Returns the app IDs, or a message saying what went wrong.
 */
export function resolveAppIds(
  args: readonly string[],
  candidates: readonly KnownGame[],
): { ids: number[] } | { error: string } {
  const ids = args.map(parseAppId);
  if (ids.every((id) => id !== null)) return { ids: ids as number[] };
  const name = args.join(" ");
  const match = findGame(name, candidates);
  switch (match.kind) {
    case "one":
      return { ids: [match.game.appId] };
    case "many": {
      const shown = match.games.slice(0, 5).map((g) => `${g.name} (${g.appId})`);
      const more = match.games.length > 5 ? `, and ${match.games.length - 5} more` : "";
      return {
        error: `'${name}' could be ${shown.join(", ")}${more}. Give more of the name or the app ID.`,
      };
    }
    case "none":
      return {
        error:
          candidates.length === 0
            ? `'${name}' is not an app ID, and no game names are known yet. Names come from the badge scan.`
            : `No game called '${name}'. Use the app ID, or a name from the last scan.`,
      };
  }
}

function isKnownGame(value: unknown): value is KnownGame {
  if (typeof value !== "object" || value === null) return false;
  const g = value as Record<string, unknown>;
  return (
    isAppId(g.appId) &&
    typeof g.name === "string" &&
    typeof g.cardsRemaining === "number" &&
    typeof g.hoursPlayed === "number"
  );
}
