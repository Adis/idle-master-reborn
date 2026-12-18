import { type CheerioAPI, load } from "cheerio";

/** A game whose trading card badge appears on the badge pages. */
export interface BadgeGame {
  appId: number;
  name: string;
  /** Card drops Steam still owes for playing this game. */
  cardsRemaining: number;
  hoursPlayed: number;
}

export interface BadgePage {
  games: BadgeGame[];
  /** How many badge pages the profile has, read from the page links. */
  pageCount: number;
}

export interface GameCardStatus {
  cardsRemaining: number;
  hoursPlayed: number;
}

/** Steam changed its HTML, or sent a page that is not a badge page. */
export class BadgePageError extends Error {
  override name = "BadgePageError";
}

/**
 * Reads one page of `/badges/`. Rows that are not game card badges (community and event
 * badges) and foil badges are left out. Expects the English page (`?l=english`).
 */
export function parseBadgePage(html: string): BadgePage {
  const $ = load(html);
  if ($(".badges_sheet").length === 0) {
    throw new BadgePageError(
      "Could not read the badge page: the badge list (.badges_sheet) is missing.",
    );
  }

  const games: BadgeGame[] = [];
  $(".badge_row.is_link").each((index, row) => {
    const $row = $(row);
    const href = $row.find("a.badge_row_overlay").attr("href");
    if (href === undefined) {
      throw new BadgePageError(
        `Could not read badge row ${index + 1}: its link (a.badge_row_overlay) is missing.`,
      );
    }
    const appId = appIdFromLink(href);
    if (appId === null || href.includes("border=1")) return; // not a game, or a foil badge

    const title = $row.find(".badge_title").first();
    if (title.length === 0) {
      throw new BadgePageError(
        `Could not read the name of app ${appId} (.badge_title is missing).`,
      );
    }
    games.push({
      appId,
      name: ownText(title) || `App ${appId}`,
      cardsRemaining: parseDrops($row.find(".progress_info_bold").first().text()),
      hoursPlayed: parseHours($row.find(".badge_title_stats_playtime").first().text()),
    });
  });

  return { games, pageCount: parsePageCount($) };
}

/** Reads `/gamecards/<appid>/` for one game. */
export function parseGameCardPage(html: string): GameCardStatus {
  const $ = load(html);
  const playtime = $(".badge_title_stats_playtime").first();
  if (playtime.length === 0) {
    throw new BadgePageError(
      "Could not read the game card page: the playtime (.badge_title_stats_playtime) is missing.",
    );
  }
  return {
    cardsRemaining: parseDrops(playtime.parent().find(".progress_info_bold").first().text()),
    hoursPlayed: parseHours(playtime.text()),
  };
}

/** `https://steamcommunity.com/id/x/gamecards/570/` → 570. Other badge links → null. */
export function appIdFromLink(href: string): number | null {
  const match = /\/gamecards\/(\d+)/.exec(href);
  return match?.[1] ? Number(match[1]) : null;
}

/** "3 card drops remaining" → 3. "No card drops remaining" or nothing → 0. */
export function parseDrops(text: string): number {
  const match = /\d+/.exec(text);
  return match ? Number(match[0]) : 0;
}

/** "1,234.5 hrs on record" → 1234.5. Nothing → 0. */
export function parseHours(text: string): number {
  const match = /\d[\d,]*(?:\.\d+)?/.exec(text);
  return match ? Number(match[0].replaceAll(",", "")) : 0;
}

function parsePageCount($: CheerioAPI): number {
  let pages = 1;
  $("a.pagelink").each((_, link) => {
    const page = Number(/[?&]p=(\d+)/.exec($(link).attr("href") ?? "")?.[1]);
    if (Number.isInteger(page) && page > pages) pages = page;
  });
  return pages;
}

/** The element's own text, without the text of child elements such as "View details". */
function ownText(element: ReturnType<CheerioAPI>): string {
  return element
    .contents()
    .filter((_, node) => node.type === "text")
    .text()
    .replace(/\s+/g, " ")
    .trim();
}
