import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, screen, within } from "@testing-library/react";
import type { Shell, ShellPrefs } from "../../src/core/shell.tsx";
import { game, state } from "./fakes.ts";
import { open } from "./render.tsx";

afterEach(cleanup);

function openSettings(change: Parameters<typeof state>[0] = {}) {
  window.location.hash = "#settings";
  return open(state(change));
}

describe("settings", () => {
  test("mode radios send setMode", async () => {
    const { transport, user } = openSettings();
    const group = screen.getByRole("group", { name: "Idle mode" });
    expect(within(group).getByRole("radio", { name: "Default, recommended" })).toHaveProperty(
      "checked",
      true,
    );
    await user.click(within(group).getByRole("radio", { name: "Solo" }));
    expect(transport.commands()).toEqual([{ type: "setMode", mode: "solo" }]);
  });

  test("whitelist mode waits for games on the whitelist", () => {
    const { set } = openSettings();
    const radio = () => screen.getByRole("radio", { name: "Whitelist" });
    expect(radio()).toHaveProperty("disabled", true);
    expect(screen.getByText("Your whitelist is empty.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add games to the whitelist" })).toHaveProperty(
      "hash",
      "#lists",
    );
    set(state({ settings: { ...state().settings, whitelist: [440] } }));
    expect(radio()).toHaveProperty("disabled", false);
  });

  test("idle order is a select", async () => {
    const { transport, user } = openSettings();
    await user.selectOptions(screen.getByLabelText("Idle order"), "most-drops");
    expect(transport.commands()).toEqual([{ type: "setSort", sort: "most-drops" }]);
  });

  test("games at once is one spinbutton with the usual keys", async () => {
    const { transport, user } = openSettings({
      settings: { ...state().settings, maxGames: 30 },
    });
    const spin = screen.getByRole("spinbutton", { name: "Games at once" });
    expect(spin.getAttribute("aria-valuenow")).toBe("30");
    await user.click(spin);
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(spin.getAttribute("aria-valuenow")).toBe("32");
    await user.keyboard("{PageDown}{Home}{End}{ArrowDown}");
    expect(transport.commands()).toEqual([
      { type: "setMaxGames", maxGames: 31 },
      { type: "setMaxGames", maxGames: 32 },
      { type: "setMaxGames", maxGames: 27 },
      { type: "setMaxGames", maxGames: 1 },
      { type: "setMaxGames", maxGames: 32 },
      { type: "setMaxGames", maxGames: 31 },
    ]);
    // The − and + buttons are for the mouse; the keyboard meets only the spinbutton.
    expect(screen.queryByRole("button", { name: /^[−+]?$/ })).toBeNull();
  });

  test("toggles are switches", async () => {
    const { transport, user } = openSettings({
      skipped: [{ ...game(5, "Night Market"), reason: "private" }],
    });
    const skip = screen.getByRole("switch", { name: "Skip private games" });
    expect(skip).toHaveProperty("checked", true);
    expect(skip.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/1 game right now/)).toBeTruthy();
    await user.click(skip);
    await user.click(screen.getByRole("switch", { name: "Full game lists in Activity" }));
    expect(transport.commands()).toEqual([
      { type: "setSkipPrivateGames", skip: false },
      { type: "setVerbose", verbose: true },
    ]);
  });

  test("sign out asks first, and Escape cancels back to the button", async () => {
    const { transport, user } = openSettings();
    const trigger = screen.getByRole("button", { name: "Sign out…" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Sign out of adis_test?" });
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Sign out" }));
    await user.tab();
    expect(document.activeElement).toBe(cancel);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await new Promise((r) => requestAnimationFrame(r));
    expect(document.activeElement).toBe(trigger);
    expect(transport.commands()).toEqual([]);

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(transport.commands()).toEqual([{ type: "logout" }]);
  });

  test("in a browser there is no This computer panel", () => {
    openSettings();
    expect(screen.queryByRole("region", { name: "This computer" })).toBeNull();
  });

  test("in the desktop app, This computer switches go to the shell", async () => {
    let prefs: ShellPrefs = { closeToTray: true, startWithSystem: false, notifyDrops: true };
    const calls: [string, boolean][] = [];
    const shell: Shell = {
      getPrefs: async () => prefs,
      setPref: async (key, value) => {
        calls.push([key, value]);
        if (key === "startWithSystem") throw "Could not change starting with the system.";
        prefs = { ...prefs, [key]: value };
        return prefs;
      },
    };
    window.location.hash = "#settings";
    const { user } = open(state(), { shell });
    const panel = await screen.findByRole("region", { name: "This computer" });
    const tray = within(panel).getByRole("switch", { name: "Close to tray" });
    expect(tray).toHaveProperty("checked", true);
    await user.click(tray);
    expect(calls).toEqual([["closeToTray", false]]);
    expect(tray).toHaveProperty("checked", false);

    // A change the OS refuses goes back, with a message.
    const start = within(panel).getByRole("switch", { name: "Start with the system" });
    await user.click(start);
    expect(start).toHaveProperty("checked", false);
    expect(
      within(screen.getByRole("region", { name: "Notifications" })).getByText(
        "Could not change starting with the system.",
      ),
    ).toBeTruthy();
  });
});
