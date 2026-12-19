import { describe, expect, test } from "bun:test";
import { describeDetail, describeEvent } from "../../src/idle/describe.ts";

const games = Array.from({ length: 30 }, (_, i) => ({
  appId: 100 + i,
  name: `Game ${i}`,
  cardsRemaining: 1,
  hoursPlayed: 0,
}));

describe("describeEvent", () => {
  const event = { type: "idling", how: "together", games, nextCheckMs: 20 * 60_000 } as const;

  test("lists three games and how many more", () => {
    expect(describeEvent(event)).toBe(
      "Idling 30 games together: Game 0, Game 1, Game 2 and 27 more. Next check in 20 min.",
    );
  });

  test("verbose lists every game", () => {
    const line = describeEvent(event, { verbose: true }) ?? "";
    expect(line).not.toContain("more");
    expect(line).toContain("Game 0, Game 1,");
    expect(line).toContain("Game 28, Game 29. Next check in 20 min.");
  });

  test("short lists look the same either way", () => {
    const few = { ...event, games: games.slice(0, 2) };
    expect(describeEvent(few, { verbose: true })).toBe(describeEvent(few));
  });
});

describe("describeDetail", () => {
  const game = (name: string, hoursPlayed: number, appId = 1) => ({
    appId,
    name,
    cardsRemaining: 2,
    hoursPlayed,
  });
  const chose = (
    mode: "default" | "solo" | "one-then-many" | "fast",
    how: "together" | "solo" | "fast",
    picked: ReturnType<typeof game>[],
    waiting: ReturnType<typeof game>[] = [],
    maxGames = 30,
  ) => describeDetail({ type: "chose", mode, how, picked, waiting, maxGames });

  test("lists the scanned games one per line", () => {
    expect(describeDetail({ type: "scanned", games: [game("Dota 2", 1.25, 570)] })).toBe(
      "Games with drops, in idle order:\n  Dota 2 (570): 2 drops left, 1.3 h played",
    );
  });

  test("says why default mode idles games together", () => {
    expect(chose("default", "together", [game("A", 0), game("B", 1)], [game("C", 5)])).toBe(
      "2 games under 2 h played idle together until they reach 2 h. Then 1 game with 2 h or more idles alone.",
    );
    expect(
      chose("default", "together", [game("A", 0), game("B", 1), game("C", 1)], [], 2),
    ).toContain("The first 2 play now, the most /max allows.");
  });

  test("says why a game idles alone", () => {
    expect(chose("default", "solo", [game("A", 3)])).toBe(
      "Only A has drops left, so it idles alone.",
    );
    expect(chose("default", "solo", [game("A", 3)], [game("B", 4)])).toBe(
      "Fewer than two games are under 2 h played, so A idles alone, first in the sort order. 1 other game waits its turn.",
    );
    expect(chose("one-then-many", "solo", [game("A", 3)], [game("B", 0)])).toContain(
      "A has 2 h or more played, so it idles alone first.",
    );
  });

  test("reports drop checks", () => {
    expect(describeDetail({ type: "checked", game: game("Dota 2", 1) })).toBe(
      "Checked Dota 2: 2 drops left.",
    );
  });

  test("ordinary events have no detail", () => {
    expect(describeDetail({ type: "paused" })).toBeNull();
  });
});
