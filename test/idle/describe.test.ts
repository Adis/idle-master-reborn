import { describe, expect, test } from "bun:test";
import { describeEvent } from "../../src/idle/describe.ts";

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
