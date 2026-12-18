import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../../src/config/settings.ts";
import { PrivateGames, type SkippedGame, scanWithSkips } from "../../src/idle/skips.ts";
import { CommunityClient } from "../../src/steam/community/web.ts";
import { isPrivateAppsUrl, privateAppsResponse, STEAM_ID } from "../helpers/fakes.ts";

const page = readFileSync(
  join(import.meta.dir, "..", "fixtures", "synthetic-badges-p1.html"),
  "utf8",
).replace(/<a class="page(link|btn)"[^>]*>[^<]*<\/a>/g, "");

const cookies = [`steamLoginSecure=${STEAM_ID}%7C%7Ctok`];

function community(privateIds: number[] | "fail") {
  let calls = 0;
  const c = new CommunityClient(STEAM_ID, cookies, async (url) => {
    if (!isPrivateAppsUrl(url)) return new Response(page);
    calls++;
    return privateIds === "fail"
      ? new Response("", { status: 500 })
      : privateAppsResponse(privateIds);
  });
  return { client: c, calls: () => calls };
}

test("PrivateGames warns once, keeps the last list and says when it recovers", async () => {
  const logs: string[] = [];
  const answers: Array<number[] | Error> = [[570], new Error("down"), new Error("down"), [440]];
  const games = new PrivateGames(
    community([]).client,
    (m) => logs.push(m),
    async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next ?? [];
    },
  );
  expect(await games.ids()).toEqual([570]);
  expect(await games.ids()).toEqual([570]);
  expect(await games.ids()).toEqual([570]);
  expect(await games.ids()).toEqual([440]);
  expect(logs).toEqual([
    "Could not get your private games from Steam (down). Only the blacklist is skipped.",
    "Got your private games from Steam again.",
  ]);
});

test("scanWithSkips leaves out blacklisted and private games and says why", async () => {
  const { client } = community([1145360]);
  let skipped: SkippedGame[] = [];
  const games = await scanWithSkips(
    client,
    { ...DEFAULT_SETTINGS, blacklist: [570] },
    new PrivateGames(client, () => {}),
    { retryDelayMs: 0, onSkipped: (s) => (skipped = s) },
  );
  expect(games.map((g) => g.appId)).not.toContain(570);
  expect(games.map((g) => g.appId)).not.toContain(1145360);
  expect(skipped.map((g) => [g.appId, g.reason])).toEqual([
    [570, "blacklisted"],
    [1145360, "private"],
  ]);
});

test("with skipPrivateGames off, private games are idled and Steam isn't asked", async () => {
  const { client, calls } = community([1145360]);
  const games = await scanWithSkips(
    client,
    { ...DEFAULT_SETTINGS, skipPrivateGames: false },
    new PrivateGames(client, () => {}),
    { retryDelayMs: 0 },
  );
  expect(games.map((g) => g.appId)).toContain(1145360);
  expect(calls()).toBe(0);
});
