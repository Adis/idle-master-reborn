import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  appIdFromLink,
  BadgePageError,
  parseBadgePage,
  parseDrops,
  parseGameCardPage,
  parseHours,
} from "../../src/steam/community/badges.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dir, "..", "fixtures", name), "utf8");

describe("badge page", () => {
  const page = parseBadgePage(fixture("synthetic-badges-p1.html"));

  test("reads game rows in page order, without foil or community badges", () => {
    expect(page.games.map((g) => g.appId)).toEqual([570, 440, 368020, 1145360, 105600]);
  });

  test("reads name, hours and drops", () => {
    expect(page.games[0]).toEqual({
      appId: 570,
      name: "Dota 2",
      cardsRemaining: 3,
      hoursPlayed: 1234.5,
    });
    expect(page.games[1]).toMatchObject({
      name: "Team Fortress 2",
      cardsRemaining: 0,
      hoursPlayed: 0.4,
    });
  });

  test("decodes entities and leaves out the View details label", () => {
    expect(page.games[3]?.name).toBe("Hades & Friends");
  });

  test("missing playtime or drop counts read as 0", () => {
    expect(page.games[3]).toMatchObject({ hoursPlayed: 0, cardsRemaining: 1 });
    expect(page.games[4]).toMatchObject({ hoursPlayed: 2, cardsRemaining: 0 });
  });

  test("reads the page count from the page links", () => {
    expect(page.pageCount).toBe(3);
    expect(parseBadgePage(fixture("synthetic-badges-last.html")).pageCount).toBe(1);
  });

  test("a page without the badge list is an error, not zero games", () => {
    expect(() => parseBadgePage("<html><body>Sign in</body></html>")).toThrow(BadgePageError);
  });

  test("a game row without a link is an error", () => {
    const html = '<div class="badges_sheet"><div class="badge_row is_link"></div></div>';
    expect(() => parseBadgePage(html)).toThrow("a.badge_row_overlay");
  });
});

test("game card page", () => {
  expect(parseGameCardPage(fixture("synthetic-gamecards.html"))).toEqual({
    cardsRemaining: 2,
    hoursPlayed: 3.7,
  });
  expect(() => parseGameCardPage("<html></html>")).toThrow(BadgePageError);
});

test("text helpers", () => {
  expect(appIdFromLink("https://steamcommunity.com/id/x/gamecards/570/")).toBe(570);
  expect(appIdFromLink("https://steamcommunity.com/id/x/badges/2")).toBeNull();
  expect(parseDrops("1 card drop remaining")).toBe(1);
  expect(parseDrops("No card drops remaining")).toBe(0);
  expect(parseHours("\u00a01,234.5 hrs on record")).toBe(1234.5);
  expect(parseHours("12 hrs on record")).toBe(12);
  expect(parseHours("")).toBe(0);
});
