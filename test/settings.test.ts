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
