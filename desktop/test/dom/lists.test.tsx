import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, screen, within } from "@testing-library/react";
import { game, HARBOR, HOLLOW, STARFALL, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(cleanup);

const HARDLIGHT = game(70, "Hardlight Run", 2, 0.4);

function openLists(change: Parameters<typeof state>[0] = {}) {
  window.location.hash = "#lists";
  return open(
    state({
      knownGames: [HOLLOW, STARFALL, HARBOR, HARDLIGHT],
      settings: { ...state().settings, blacklist: [10] },
      ...change,
    }),
  );
}

const panel = (name: string) => screen.getByRole("region", { name });

describe("lists", () => {
  test("shows each list with its games, and an empty whitelist", () => {
    openLists();
    const black = panel("Blacklist");
    expect(within(black).getByText("1 game")).toBeTruthy();
    expect(within(black).getByText("Hollow Lantern")).toBeTruthy();
    const white = panel("Whitelist");
    expect(within(white).getByText("Empty")).toBeTruthy();
    expect(within(white).getByText("No games yet")).toBeTruthy();
    expect(within(white).getByText(/Your mode is Default, so this list does nothing/)).toBeTruthy();
  });

  test("Remove takes a game off the list", async () => {
    const { transport, user } = openLists();
    await user.click(
      screen.getByRole("button", { name: "Remove Hollow Lantern from the blacklist" }),
    );
    expect(transport.commands()).toEqual([{ type: "setList", list: "blacklist", appIds: [] }]);
  });

  test("search finds games from past scans, ignoring accents, and adds one", async () => {
    const { transport, user } = openLists();
    const search = within(panel("Blacklist")).getByRole("searchbox", {
      name: "Add a game to the blacklist",
    });
    await user.type(search, "HÁR");
    const matches = screen.getByRole("list", { name: "Games to add to the blacklist" });
    expect(
      within(matches)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Paper HarborBlacklist", "Hardlight RunBlacklist"]);
    await user.click(within(matches).getByRole("button", { name: "Blacklist Hardlight Run" }));
    expect(transport.commands()).toEqual([
      { type: "setList", list: "blacklist", appIds: [10, 70] },
    ]);
    expect((search as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(search);
  });

  test("an app ID that no scan has seen can be added too", async () => {
    const { transport, user } = openLists();
    await user.type(
      within(panel("Whitelist")).getByRole("searchbox", { name: "Add a game to the whitelist" }),
      "440",
    );
    await user.click(screen.getByRole("button", { name: "Whitelist app 440" }));
    expect(transport.commands()).toEqual([{ type: "setList", list: "whitelist", appIds: [440] }]);
  });

  test("games already listed aren't offered again", async () => {
    const { user } = openLists();
    await user.type(
      within(panel("Blacklist")).getByRole("searchbox", { name: "Add a game to the blacklist" }),
      "hollow",
    );
    expect(within(panel("Blacklist")).getByRole("status").textContent).toBe(
      "No game in your scans matches.",
    );
  });

  test("Add games moves focus to the search field", async () => {
    const { user } = openLists();
    await user.click(within(panel("Whitelist")).getByRole("button", { name: "Add games" }));
    expect(document.activeElement).toBe(
      within(panel("Whitelist")).getByRole("searchbox", { name: "Add a game to the whitelist" }),
    );
  });

  test("says when private games are skipped, with a link to Settings", () => {
    openLists({ skipped: [{ ...HARDLIGHT, reason: "private" }] });
    expect(screen.getByText(/1 private game is skipped/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change in Settings" }).getAttribute("href")).toBe(
      "#settings",
    );
  });

  test("in whitelist mode the whitelist says it is in use", () => {
    openLists({ settings: { ...state().settings, mode: "whitelist" } });
    expect(within(panel("Whitelist")).getByText(/Whitelist mode is on/)).toBeTruthy();
  });
});
