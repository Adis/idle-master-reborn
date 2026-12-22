import { afterEach, describe, expect, jest, test } from "bun:test";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { TOAST_MS } from "../../src/ui/toasts.tsx";
import { game, HARBOR, HOLLOW, idlingState, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const toasts = () => screen.getByRole("region", { name: "Notifications" });
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe("toasts", () => {
  test("blacklisting a game offers Undo, which takes back only that game", async () => {
    const { transport, set, user } = open(idlingState());
    await user.click(screen.getByRole("button", { name: "More actions for Starfall Tactics" }));
    await user.click(screen.getByRole("menuitem", { name: "Blacklist this game" }));
    const region = toasts();
    expect(
      within(region).getByText("Starfall Tactics blacklisted. It won't be idled."),
    ).toBeTruthy();

    // The core confirms, and meanwhile another game was blacklisted elsewhere.
    set(idlingState({ settings: { ...state().settings, blacklist: [20, 99] } }));
    await user.click(within(region).getByRole("button", { name: "Undo" }));
    expect(transport.commands()).toEqual([
      { type: "setList", list: "blacklist", appIds: [20] },
      { type: "setList", list: "blacklist", appIds: [99] },
    ]);
    expect(within(region).queryByRole("listitem")).toBeNull();
  });

  test("blacklisting several from Games says how many", async () => {
    window.location.hash = "#games";
    const { user } = open(state({ lastScan: [HOLLOW, HARBOR, game(60, "Moss & Iron")] }));
    await user.click(screen.getByRole("checkbox", { name: "Select Hollow Lantern" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Paper Harbor" }));
    const bar = screen.getByRole("region", { name: "Selected games" });
    await user.click(within(bar).getByRole("button", { name: "Blacklist" }));
    expect(within(toasts()).getByText("2 games blacklisted.")).toBeTruthy();
  });

  test("a toast with Undo stays; Dismiss closes it", async () => {
    const { user } = open(idlingState());
    await user.click(screen.getByRole("button", { name: "More actions for Hollow Lantern" }));
    await user.click(screen.getByRole("menuitem", { name: "Blacklist this game" }));
    jest.useFakeTimers();
    wait(TOAST_MS + 50);
    jest.useRealTimers();
    expect(within(toasts()).getAllByRole("listitem")).toHaveLength(1);
    await user.click(within(toasts()).getByRole("button", { name: "Dismiss" }));
    expect(within(toasts()).queryByRole("listitem")).toBeNull();
  });

  test("a failed command shows a warning that fades, but not while hovered", async () => {
    jest.useFakeTimers();
    const { transport } = open(state());
    act(() => transport.emit({ type: "result", id: 1, ok: false, error: "Not idling." }));
    const item = within(toasts()).getByRole("listitem");
    expect(item.textContent).toContain("Not idling.");
    wait(TOAST_MS / 2);
    fireEvent.mouseEnter(item);
    wait(TOAST_MS * 2);
    expect(within(toasts()).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.mouseLeave(item);
    wait(TOAST_MS / 2 - 100);
    expect(within(toasts()).getAllByRole("listitem")).toHaveLength(1);
    wait(200);
    expect(within(toasts()).queryByRole("listitem")).toBeNull();

    // The same message again still shows.
    act(() => transport.emit({ type: "error", error: "Not idling." }));
    expect(within(toasts()).getAllByRole("listitem")).toHaveLength(1);
  });
});
