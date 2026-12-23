import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { gameRows } from "../../src/ui/games-model.ts";
import { game, HARBOR, HOLLOW, idlingState, STARFALL, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(cleanup);

const DONE = game(40, "Deep Signal", 0, 2.6);
const PRIVATE = game(50, "Night Market 99", 3, 0.2);
const BANNED = game(60, "Glass Choir", 2, 2.7);

function scanned() {
  return idlingState({
    knownGames: [HOLLOW, STARFALL, HARBOR, DONE, PRIVATE, BANNED],
    skipped: [
      { ...PRIVATE, reason: "private" },
      { ...BANNED, reason: "blacklisted" },
    ],
    settings: { ...idlingState().settings, blacklist: [60] },
  });
}

const rowNames = () =>
  within(screen.getByRole("table"))
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);

function openGames(initial = scanned()) {
  window.location.hash = "#games";
  return open(initial);
}

describe("game rows", () => {
  test("every known game gets what is happening to it now", () => {
    const status = Object.fromEntries(gameRows(scanned()).map((r) => [r.name, r.status]));
    expect(status).toEqual({
      "Hollow Lantern": "idling",
      "Starfall Tactics": "idling",
      "Paper Harbor": "next",
      "Deep Signal": "done",
      "Night Market 99": "private",
      "Glass Choir": "blacklisted",
    });
  });

  test("before any scan, games from earlier runs are not scanned yet", () => {
    const rows = gameRows(state({ knownGames: [HOLLOW] }));
    expect(rows.map((r) => r.status)).toEqual(["unscanned"]);
  });
});

describe("games screen", () => {
  test("each row's menu cell has text, so WebKitGTK survives a screen reader reading it", () => {
    openGames();
    const button = screen.getByRole("button", { name: "More actions for Hollow Lantern" });
    expect(button.closest("td")?.textContent).toBe("More actions for Hollow Lantern");
  });

  test("lists games in idle order with their status", () => {
    openGames();
    expect(screen.getByRole("heading", { level: 1, name: "Games" })).toBeTruthy();
    expect(rowNames()).toEqual([
      "Hollow Lantern",
      "Starfall Tactics",
      "Paper Harbor",
      "Night Market 99",
      "Glass Choir",
      "Deep Signal",
    ]);
    const harbor = screen.getByRole("rowheader", { name: "Paper Harbor" }).closest("tr");
    expect(harbor && within(harbor).getByText("Up next")).toBeTruthy();
  });

  test("filters with pressed chips and counts", async () => {
    const { user } = openGames();
    const skipped = screen.getByRole("button", { name: "Skipped 2" });
    expect(skipped.getAttribute("aria-pressed")).toBe("false");
    await user.click(skipped);
    expect(skipped.getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["Night Market 99", "Glass Choir"]);
    await user.click(screen.getByRole("button", { name: "Active 3" }));
    expect(rowNames()).toEqual(["Hollow Lantern", "Starfall Tactics", "Paper Harbor"]);
  });

  test("searches by name, ignoring case and accents, and Ctrl+F focuses the field", async () => {
    const { user } = openGames();
    await user.keyboard("{Control>}f{/Control}");
    const search = screen.getByRole("searchbox", { name: "Search games" });
    expect(document.activeElement).toBe(search);
    await user.type(search, "HÁRB");
    expect(rowNames()).toEqual(["Paper Harbor"]);
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.getByText("No games match.")).toBeTruthy();
  });

  test("sorts by name or cards left", async () => {
    const { user } = openGames();
    await user.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "name");
    expect(rowNames()[0]).toBe("Deep Signal");
    await user.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "cards");
    expect(rowNames()[0]).toBe("Starfall Tactics");
  });

  test("blacklists the selected games at once", async () => {
    const { transport, user } = openGames();
    await user.click(screen.getByRole("checkbox", { name: "Select Hollow Lantern" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Paper Harbor" }));
    const bar = screen.getByRole("region", { name: "Selected games" });
    expect(within(bar).getByText("2 selected")).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Blacklist" }));
    expect(transport.commands()).toEqual([
      { type: "setList", list: "blacklist", appIds: [60, 10, 30] },
    ]);
    expect(screen.queryByRole("region", { name: "Selected games" })).toBeNull();
  });

  test("select all picks every shown game", async () => {
    const { user } = openGames();
    await user.click(screen.getByRole("button", { name: "Skipped 2" }));
    await user.click(screen.getByRole("checkbox", { name: "Select all shown games" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
  });

  test("a blacklisted game's menu takes it off the list", async () => {
    const { transport, user } = openGames();
    await user.click(screen.getByRole("button", { name: "More actions for Glass Choir" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove from blacklist" }));
    expect(transport.commands()).toEqual([{ type: "setList", list: "blacklist", appIds: [] }]);
  });

  test("says what to do when no game is known yet", () => {
    openGames(state());
    expect(screen.getByText(/Start idling once/)).toBeTruthy();
  });
});

test("announces how many games a search finds", async () => {
  const { user } = openGames();
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("");
  const search = screen.getByRole("searchbox", { name: "Search games" });
  await user.type(search, "hollow");
  await waitFor(() => expect(status.textContent).toBe("1 game found."));
  await user.type(search, "zzz");
  await waitFor(() => expect(status.textContent).toBe("No games match."));
  await user.clear(search);
  await waitFor(() => expect(status.textContent).toBe(""));
});
