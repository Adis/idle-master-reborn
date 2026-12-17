import { expect, test } from "bun:test";
import { resolvePaths } from "../src/config/paths.ts";

test("defaults to ~/.config and ~/.local/state", () => {
  expect(resolvePaths({}, "/home/ana")).toEqual({
    config: "/home/ana/.config/idle-master",
    state: "/home/ana/.local/state/idle-master",
  });
});

test("honours absolute XDG variables", () => {
  const env = { XDG_CONFIG_HOME: "/cfg", XDG_STATE_HOME: "/st" };
  expect(resolvePaths(env, "/home/ana")).toEqual({
    config: "/cfg/idle-master",
    state: "/st/idle-master",
  });
});

test("ignores relative XDG variables, as the spec requires", () => {
  expect(resolvePaths({ XDG_CONFIG_HOME: "relative" }, "/home/ana").config).toBe(
    "/home/ana/.config/idle-master",
  );
});
