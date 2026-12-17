import { describe, expect, test } from "bun:test";
import pkg from "../package.json" with { type: "json" };
import { run } from "../src/cli.ts";

describe("cli", () => {
  test("--version prints the package version", () => {
    expect(run(["--version"])).toEqual({ exitCode: 0, stdout: pkg.version });
    expect(run(["-v"]).stdout).toBe(pkg.version);
  });

  test("no arguments prints help", () => {
    const result = run([]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Usage:");
  });

  test("an unknown option fails with exit code 2", () => {
    const result = run(["--nope"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--help");
  });
});
