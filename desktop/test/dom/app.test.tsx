import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ServeState } from "../../../src/serve/protocol.ts";
import { CoreProvider } from "../../src/core/context.tsx";
import { CoreStore } from "../../src/core/store.ts";
import { App } from "../../src/ui/App.tsx";
import { FakeTransport, idlingState, logLine, state } from "./fakes.ts";

afterEach(cleanup);

function open(initial: ServeState) {
  const transport = new FakeTransport();
  const store = new CoreStore(transport);
  render(
    <CoreProvider store={store}>
      <App />
    </CoreProvider>,
  );
  act(() => {
    transport.connect();
    transport.emit({ type: "hello", version: "1.0.1", protocol: 1 });
    transport.emit({ type: "state", state: initial });
  });
  const set = (next: ServeState) => act(() => transport.emit({ type: "state", state: next }));
  return { transport, store, set, user: userEvent.setup() };
}

describe("shell", () => {
  test("has a main landmark, named nav links and the account", () => {
    open(state());
    expect(screen.getByRole("main")).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    const links = within(nav)
      .getAllByRole("link")
      .map((l) => l.textContent);
    expect(links).toEqual(["Now idling", "Games", "Lists", "Stats", "Settings"]);
    expect(within(nav).getByRole("link", { name: "Now idling" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByText("adis_test")).toBeTruthy();
    expect(screen.getByText("Version 1.0.1")).toBeTruthy();
  });

  test("nav moves between screens", async () => {
    const { user } = open(state());
    await user.click(screen.getByRole("link", { name: "Games" }));
    expect(screen.getByRole("heading", { level: 1, name: "Games" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Games" }).getAttribute("aria-current")).toBe("page");
  });
});

describe("now idling", () => {
  test("ready: Start idling sends start, and so does Space", async () => {
    const { transport, user } = open(state({ dropsLeft: 17, lastScan: [] }));
    expect(screen.getByRole("heading", { name: "Ready to idle" })).toBeTruthy();
    const start = screen.getByRole("button", { name: "Start idling" });
    expect(start.getAttribute("aria-keyshortcuts")).toBe("Space");
    await user.click(start);
    await user.keyboard(" ");
    expect(transport.commands()).toEqual([{ type: "start" }, { type: "start" }]);
  });

  test("idling: games, run totals, and Pause, Next batch, Stop", async () => {
    const { transport, user } = open(idlingState());
    expect(screen.getByRole("heading", { level: 1, name: "Now idling" })).toBeTruthy();
    expect(
      screen.getByText("2 games idle together until each reaches 2 hours, then one at a time."),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Hollow Lantern" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Starfall Tactics" })).toBeTruthy();
    expect(screen.getByText("7 cards")).toBeTruthy();
    expect(screen.getByText(/Next drop check 4:1\d/)).toBeTruthy();
    expect(screen.getByText("2 h 14 m idled")).toBeTruthy();
    // Paper Harbor waits its turn.
    expect(
      within(screen.getByRole("region", { name: "Up next" })).getByText("Paper Harbor"),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Pause" }));
    await user.click(screen.getByRole("button", { name: "Next batch" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await user.keyboard("n");
    expect(transport.commands()).toEqual([
      { type: "pause" },
      { type: "skip" },
      { type: "stop" },
      { type: "skip" },
    ]);
  });

  test("paused: Resume, and Space resumes", async () => {
    const { transport, user } = open(idlingState({ phase: "paused" }));
    expect(screen.getByRole("heading", { level: 1, name: "Paused" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next batch" })).toBeNull();
    await user.keyboard(" ");
    expect(transport.commands()).toEqual([{ type: "resume" }]);
  });

  test("the countdown is not inside a live region", () => {
    open(idlingState());
    const countdown = screen.getByText(/Next drop check/);
    expect(countdown.closest("[aria-live],[role=log],[role=status],[role=alert]")).toBeNull();
  });

  test("Steam busy elsewhere shows a banner", () => {
    open(idlingState({ phase: "busy-elsewhere" }));
    expect(screen.getByRole("status").textContent).toContain("Steam is in use on another device");
  });

  test("signed out says how to sign in", () => {
    open(state({ phase: "signed-out", account: null }));
    expect(screen.getByRole("heading", { name: "Not signed in" })).toBeTruthy();
    expect(screen.getByText(/idle-master login/)).toBeTruthy();
  });

  test("an error shows the last error line and Try again", async () => {
    const { transport, user } = open(state({ phase: "error" }));
    act(() => transport.emit({ type: "log", line: logLine("Could not reach Steam.", "error") }));
    expect(screen.getByText("Could not reach Steam.", { selector: "p" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(transport.commands()).toEqual([{ type: "start" }]);
  });
});

describe("game menu", () => {
  test("opens from the keyboard, moves with arrows and closes with Escape", async () => {
    const { user } = open(idlingState());
    const button = screen.getByRole("button", { name: "More actions for Hollow Lantern" });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    button.focus();
    await user.keyboard("{Enter}");
    const menu = screen.getByRole("menu", { name: "More actions for Hollow Lantern" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Open store page", "Blacklist this game"]);
    expect(items.every((i) => i.getAttribute("tabindex") === "-1")).toBe(true);
    expect(document.activeElement).toBe(items[0] ?? null);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[1] ?? null);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[0] ?? null);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(items[1] ?? null);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  test("Blacklist this game adds it to the blacklist", async () => {
    const { transport, user } = open(idlingState());
    await user.click(screen.getByRole("button", { name: "More actions for Starfall Tactics" }));
    await user.click(screen.getByRole("menuitem", { name: "Blacklist this game" }));
    expect(transport.commands()).toEqual([{ type: "setList", list: "blacklist", appIds: [20] }]);
  });

  test("the store link opens Steam's page", async () => {
    const { user } = open(idlingState());
    await user.click(screen.getByRole("button", { name: "More actions for Hollow Lantern" }));
    const link = screen.getByRole("menuitem", { name: "Open store page" });
    expect(link.getAttribute("href")).toBe("https://store.steampowered.com/app/10/");
  });
});

describe("activity", () => {
  test("shows drops and state changes in a log, without routine lines", () => {
    const { transport } = open(idlingState());
    act(() => {
      transport.emit({
        type: "log",
        line: logLine("Card dropped: Hollow Lantern, 2 left.", "good"),
      });
      transport.emit({ type: "log", line: logLine("Loading badge page 2", "dim") });
      transport.emit({
        type: "log",
        line: logLine("Badge page 2 loaded", "dim", { verboseOnly: true }),
      });
    });
    const log = screen.getByRole("log", { name: "Activity" });
    expect(
      within(log)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["14:02Card dropped: Hollow Lantern, 2 left."]);
  });
});

describe("connection", () => {
  test("says when the idler is gone", () => {
    const { transport } = open(state());
    act(() => transport.emit({ type: "bye" }));
    expect(screen.getByRole("alert").textContent).toContain("Lost the connection");
  });
});
