import { systemClock } from "../../idle/clock.ts";
import {
  type BadgeGame,
  type GameCardStatus,
  parseBadgePage,
  parseGameCardPage,
} from "./badges.ts";
import { type CommunityClient, pageSignedInAs } from "./web.ts";

/** Event badges that show up like games but never drop cards (kept from Idle Master). */
export const DEFAULT_SKIPPED_APP_IDS: readonly number[] = [368020, 335590];

export interface ScanOptions {
  /** App IDs to leave out, such as a blacklist. */
  skipAppIds?: Iterable<number>;
  /** Called for each game left out because of skipAppIds. */
  onSkip?: (game: BadgeGame) => void;
  /** Called before each page is loaded. */
  onPage?: (page: number, pageCount: number) => void;
  /** Called with each page's raw HTML, for saving test samples. */
  onHtml?: (name: string, html: string) => Promise<void>;
  /** Called when a page load fails and will be tried again. */
  onAttemptFailed?: (failure: AttemptFailure) => void;
  /** Aborts page loads and the waits between attempts, such as when the user quits. */
  signal?: AbortSignal;
  /** Attempts per page. */
  attempts?: number;
  /** Wait between failed attempts. */
  retryDelayMs?: number;
}

export interface AttemptFailure {
  /** The page, such as "/badges/?p=2". */
  path: string;
  attempt: number;
  attempts: number;
  error: string;
  retryInMs: number;
}

export class NotSignedInError extends Error {
  override name = "NotSignedInError";
  constructor() {
    super("Steam showed the badge page signed out. Run `idle-master whoami` to check the session.");
  }
}

/** Reads every badge page and returns the games in Steam's order, without skipped ones. */
export async function scanBadges(
  client: CommunityClient,
  options: ScanOptions = {},
): Promise<BadgeGame[]> {
  const skip = new Set([...DEFAULT_SKIPPED_APP_IDS, ...(options.skipAppIds ?? [])]);
  const games = new Map<number, BadgeGame>();

  let pageCount = 1;
  for (let page = 1; page <= pageCount; page++) {
    options.onPage?.(page, pageCount);
    const html = await load(client, `/badges/?p=${page}`, options);
    await options.onHtml?.(`badges-p${page}.html`, html);
    const parsed = parseBadgePage(html);
    if (page === 1) pageCount = parsed.pageCount;
    for (const game of parsed.games) {
      if (!skip.has(game.appId)) games.set(game.appId, game);
      else if (!DEFAULT_SKIPPED_APP_IDS.includes(game.appId)) options.onSkip?.(game);
    }
  }
  return [...games.values()];
}

/** Rechecks one game, for use while idling. */
export async function checkGame(
  client: CommunityClient,
  appId: number,
  options: Pick<
    ScanOptions,
    "attempts" | "retryDelayMs" | "onHtml" | "onAttemptFailed" | "signal"
  > = {},
): Promise<GameCardStatus> {
  const html = await load(client, `/gamecards/${appId}/`, options);
  await options.onHtml?.(`gamecards-${appId}.html`, html);
  return parseGameCardPage(html);
}

async function load(
  client: CommunityClient,
  path: string,
  {
    attempts = 3,
    retryDelayMs = 2000,
    onAttemptFailed,
    signal,
  }: Pick<ScanOptions, "attempts" | "retryDelayMs" | "onAttemptFailed" | "signal">,
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      signal?.throwIfAborted();
      const html = await client.getProfilePage(path, signal);
      // A signed-out page would parse, but without any drop counts.
      if (pageSignedInAs(html) !== client.steamId) throw new NotSignedInError();
      return html;
    } catch (error) {
      if (error instanceof NotSignedInError || signal?.aborted) throw error;
      lastError = error;
      if (attempt < attempts) {
        onAttemptFailed?.({
          path,
          attempt,
          attempts,
          error: error instanceof Error ? error.message : String(error),
          retryInMs: retryDelayMs,
        });
        await systemClock.sleep(retryDelayMs, signal);
      }
    }
  }
  throw lastError;
}
