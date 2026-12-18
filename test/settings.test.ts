import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  parseAppId,
  parseSettings,
  SettingsError,
  saveSettings,
} from "../src/config/settings.ts";

const dir = () => mkdtemp(join(tmpdir(), "idle-master-settings-"));

describe("settings", () => {
  test("a missing file gives the defaults", async () => {
    expect(await loadSettings(join(await dir(), "nope"))).toEqual({ ...DEFAULT_SETTINGS });
  });

  test("saves and loads", async () => {
    const config = join(await dir(), "config");
    const settings = { ...DEFAULT_SETTINGS, mode: "fast" as const, blacklist: [570], maxGames: 10 };
    await saveSettings(config, settings);
    expect(await loadSettings(config)).toEqual(settings);
  });

  test("missing keys fall back to defaults and lists lose duplicates", () => {
    expect(parseSettings({ whitelist: [440, 440, 570] })).toEqual({
      ...DEFAULT_SETTINGS,
      whitelist: [440, 570],
    });
  });

  test("names the key with a wrong value", () => {
    expect(() => parseSettings({ mode: "turbo" })).toThrow(/"mode" must be one of/);
    expect(() => parseSettings({ maxGames: 33 })).toThrow(/"maxGames" must be a whole number/);
    expect(() => parseSettings({ blacklist: ["570"] })).toThrow(/"blacklist" must be a list/);
    expect(() => parseSettings([])).toThrow(SettingsError);
    expect(() => parseSettings({ skipPrivateGames: "yes" })).toThrow(/"skipPrivateGames"/);
  });

  test("private games are skipped unless turned off", () => {
    expect(DEFAULT_SETTINGS.skipPrivateGames).toBe(true);
    expect(parseSettings({ skipPrivateGames: false }).skipPrivateGames).toBe(false);
  });

  test("broken JSON is an error, not a silent reset", async () => {
    const config = await dir();
    await mkdir(config, { recursive: true });
    await writeFile(join(config, "config.json"), "{ mode: ");
    await expect(loadSettings(config)).rejects.toThrow(/not valid JSON/);
  });

  test("parses app IDs", () => {
    expect(parseAppId("570")).toBe(570);
    expect(parseAppId("0")).toBeNull();
    expect(parseAppId("-1")).toBeNull();
    expect(parseAppId("5.5")).toBeNull();
    expect(parseAppId("dota")).toBeNull();
  });
});

describe("statistics", () => {
  test("counts a run and adds it to the saved totals", async () => {
    const { StatsTracker, loadStats, formatDuration } = await import("../src/stats/stats.ts");
    const state = await dir();
    const first = await StatsTracker.open(state);
    first.onEvent({ type: "idled", ms: 90 * 60_000, games: 2 });
    first.onEvent({
      type: "drop",
      game: { appId: 1, name: "A", hoursPlayed: 3, cardsRemaining: 1 },
      dropped: 2,
    });
    first.onEvent({
      type: "game-done",
      game: { appId: 1, name: "A", hoursPlayed: 3, cardsRemaining: 0 },
    });
    await first.flush();
    const second = await StatsTracker.open(state);
    second.onEvent({ type: "idled", ms: 60_000, games: 1 });
    await second.flush();
    expect((await loadStats(state)).allTime).toEqual({
      idledMs: 91 * 60_000,
      cardsDropped: 2,
      gamesFinished: 1,
      runs: 2,
    });
    expect(second.run.idledMs).toBe(60_000);
    expect(formatDuration(91 * 60_000)).toBe("1 h 31 min");
    expect(formatDuration(30_000)).toBe("30 s");
  });

  test("a broken stats file starts from zero", async () => {
    const { loadStats } = await import("../src/stats/stats.ts");
    const state = await dir();
    await writeFile(join(state, "stats.json"), "not json");
    expect((await loadStats(state)).allTime.runs).toBe(0);
  });
});
