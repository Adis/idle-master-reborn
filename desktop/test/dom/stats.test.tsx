import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, screen, within } from "@testing-library/react";
import { game, HARBOR, HOLLOW, STARFALL, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(cleanup);

function openStats(change: Parameters<typeof state>[0] = {}) {
  window.location.hash = "#stats";
  return open(state(change));
}

describe("stats", () => {
  test("before any run, says so", () => {
    openStats();
    expect(screen.getByText(/No runs yet/)).toBeTruthy();
    expect(screen.getByText(/Shows after the first scan/)).toBeTruthy();
  });

  test("sums up all time and this run", () => {
    openStats({
      allTime: { idledMs: 41 * 3_600_000, cardsDropped: 57, gamesFinished: 12, runs: 23 },
      run: { idledMs: 2 * 3_600_000 + 14 * 60_000, cardsDropped: 3, gamesFinished: 1 },
      dropsLeft: 17,
      lastScan: [HOLLOW, STARFALL, HARBOR],
    });
    const lead = screen.getByText(/cards collected from/);
    expect(lead.textContent).toBe(
      "57 cards collected from 12 finished games, over 41 h of idling in 23 runs. 17 cards are still to drop.",
    );
    const run = screen.getByRole("region", { name: "This run" });
    expect(within(run).getByText("2 h 14 m")).toBeTruthy();
    const all = screen.getByRole("region", { name: "All time" });
    expect(within(all).getByText("23")).toBeTruthy();
  });

  test("lists the games with the most cards left", () => {
    openStats({
      allTime: { idledMs: 0, cardsDropped: 0, gamesFinished: 0, runs: 1 },
      lastScan: [HOLLOW, STARFALL, HARBOR, game(40, "Moss & Iron", 1, 2)],
    });
    const table = screen.getByRole("table");
    const names = within(table)
      .getAllByRole("rowheader")
      .map((cell) => cell.textContent);
    expect(names).toEqual(["Starfall Tactics", "Hollow Lantern", "Paper Harbor", "Moss & Iron"]);
  });
});
