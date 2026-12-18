import { describe, expect, test } from "bun:test";
import { resolvePaths } from "../src/config/paths.ts";

test("defaults to ~/.config and ~/.local/state", () => {
  expect(resolvePaths({}, "/home/ana", "linux")).toEqual({
    config: "/home/ana/.config/idle-master",
    state: "/home/ana/.local/state/idle-master",
  });
});

test("honours absolute XDG variables", () => {
  const env = { XDG_CONFIG_HOME: "/cfg", XDG_STATE_HOME: "/st" };
  expect(resolvePaths(env, "/home/ana", "linux")).toEqual({
    config: "/cfg/idle-master",
    state: "/st/idle-master",
  });
});

test("ignores relative XDG variables, as the spec requires", () => {
  expect(resolvePaths({ XDG_CONFIG_HOME: "relative" }, "/home/ana", "linux").config).toBe(
    "/home/ana/.config/idle-master",
  );
});

describe("on Windows", () => {
  const home = "C:\\Users\\ana";

  test("uses APPDATA and LOCALAPPDATA", () => {
    const env = { APPDATA: "D:\\Roaming", LOCALAPPDATA: "D:\\Local" };
    expect(resolvePaths(env, home, "win32")).toEqual({
      config: "D:\\Roaming\\idle-master",
      state: "D:\\Local\\idle-master",
    });
  });

  test("falls back to the profile's AppData folders", () => {
    expect(resolvePaths({}, home, "win32")).toEqual({
      config: "C:\\Users\\ana\\AppData\\Roaming\\idle-master",
      state: "C:\\Users\\ana\\AppData\\Local\\idle-master",
    });
  });

  test("ignores XDG variables", () => {
    expect(resolvePaths({ XDG_CONFIG_HOME: "/cfg" }, home, "win32").config).toBe(
      "C:\\Users\\ana\\AppData\\Roaming\\idle-master",
    );
  });
});
