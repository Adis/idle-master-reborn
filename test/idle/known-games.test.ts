import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  describeAppIds,
  findGame,
  KNOWN_GAMES_FILE,
  loadKnownGames,
  mergeKnownGames,
  rememberGames,
  resolveAppIds,
} from "../../src/idle/known-games.ts";

const game = (appId: number, name: string, cardsRemaining = 0) => ({
  appId,
  name,
  cardsRemaining,
  hoursPlayed: 1,
});

test("remembers games across scans, newest values winning", async () => {
  const dir = await mkdtemp(join(tmpdir(), "idle-master-known-"));
  expect(await loadKnownGames(dir)).toEqual([]);
  await rememberGames(dir, [game(570, "Dota 2", 3), game(440, "Team Fortress 2")]);
  const merged = await rememberGames(dir, [game(570, "Dota 2", 2)]);
  expect(merged).toEqual([game(570, "Dota 2", 2), game(440, "Team Fortress 2")]);
  expect(await loadKnownGames(dir)).toEqual(merged);
});

test("a broken file means no names, not an error", async () => {
  const dir = await mkdtemp(join(tmpdir(), "idle-master-known-"));
  await writeFile(join(dir, KNOWN_GAMES_FILE), "{ nope");
  expect(await loadKnownGames(dir)).toEqual([]);
  await writeFile(
    join(dir, KNOWN_GAMES_FILE),
    JSON.stringify({ games: [{ appId: "x" }, game(1, "A")] }),
  );
  expect(await loadKnownGames(dir)).toEqual([game(1, "A")]);
});

test("merge sorts by name", () => {
  expect(mergeKnownGames([game(2, "B")], [game(1, "A")]).map((g) => g.name)).toEqual(["A", "B"]);
});

test("describes app IDs with names where known", () => {
  expect(describeAppIds([570, 10], [game(570, "Dota 2")])).toBe("Dota 2 (570), 10");
  expect(describeAppIds([], [])).toBe("");
});

test("finds a game by exact name, then start, then any part, ignoring punctuation", () => {
  const hl2 = game(220, "Half-Life 2");
  const lostCoast = game(340, "Half-Life 2: Lost Coast");
  const games = [hl2, lostCoast, game(570, "Dota 2")];
  expect(findGame("half life 2", games)).toEqual({ kind: "one", game: hl2 });
  expect(findGame("lost", games)).toEqual({ kind: "one", game: lostCoast });
  expect(findGame("half", games).kind).toBe("many");
  expect(findGame("portal", games).kind).toBe("none");
  expect(findGame("  ", games).kind).toBe("none");
});

test("resolves app IDs as they are and names to one app ID", () => {
  const games = [game(570, "Dota 2")];
  expect(resolveAppIds(["570", "440"], games)).toEqual({ ids: [570, 440] });
  expect(resolveAppIds(["dota", "2"], games)).toEqual({ ids: [570] });
  expect(resolveAppIds(["dota"], [])).toEqual({
    error:
      "'dota' is not an app ID, and no game names are known yet. Names come from the badge scan.",
  });
});
