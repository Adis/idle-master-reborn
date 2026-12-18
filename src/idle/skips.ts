import type { Settings } from "../config/settings.ts";
import type { BadgeGame } from "../steam/community/badges.ts";
import { fetchPrivateAppIds } from "../steam/community/private-apps.ts";
import { type ScanOptions, scanBadges } from "../steam/community/scanner.ts";
import type { CommunityClient } from "../steam/community/web.ts";

export type SkipReason = "blacklisted" | "private";
export type SkippedGame = BadgeGame & { reason: SkipReason };

/**
 * The account's private games, read from Steam on each call. When Steam doesn't answer,
 * it says so once and keeps the last list it got, so idling never stops for this.
 */
export class PrivateGames {
  #last: number[] = [];
  #warned = false;

  constructor(
    private readonly community: CommunityClient,
    private readonly log: (message: string) => void,
    private readonly fetch: (client: CommunityClient) => Promise<number[]> = fetchPrivateAppIds,
  ) {}

  async ids(): Promise<number[]> {
    try {
      const ids = await this.fetch(this.community);
      if (this.#warned) this.log("Got your private games from Steam again.");
      this.#warned = false;
      this.#last = ids;
    } catch (error) {
      if (!this.#warned) {
        const why = error instanceof Error ? error.message : String(error);
        this.log(
          `Could not get your private games from Steam (${why}). Only the blacklist is skipped.`,
        );
        this.#warned = true;
      }
    }
    return this.#last;
  }
}

/** Scans the badge pages, leaving out blacklisted games and, if set, private ones. */
export async function scanWithSkips(
  community: CommunityClient,
  settings: Settings,
  privateGames: PrivateGames,
  options: Omit<ScanOptions, "skipAppIds" | "onSkip"> & {
    onSkipped?: (games: SkippedGame[]) => void;
    /** Every game with cards the scan found, skipped ones included. */
    onGames?: (games: BadgeGame[]) => void;
  } = {},
): Promise<BadgeGame[]> {
  const blacklist = new Set(settings.blacklist);
  const privateIds = new Set(settings.skipPrivateGames ? await privateGames.ids() : []);
  const skipped: SkippedGame[] = [];
  const { onSkipped, onGames, ...scanOptions } = options;
  const games = await scanBadges(community, {
    ...scanOptions,
    skipAppIds: [...blacklist, ...privateIds],
    onSkip: (game) =>
      skipped.push({ ...game, reason: blacklist.has(game.appId) ? "blacklisted" : "private" }),
  });
  onSkipped?.(skipped);
  onGames?.([...games, ...skipped.map(({ reason: _, ...game }) => game)]);
  return games;
}
