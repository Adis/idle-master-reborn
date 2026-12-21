import { describe, expect, test } from "bun:test";
import pkg from "../package.json" with { type: "json" };
import { run } from "../src/cli.ts";
import { testDeps } from "./helpers/fakes.ts";

describe("cli", () => {
  test("--version prints the package version", async () => {
    expect(await run(["--version"])).toEqual({ exitCode: 0, stdout: pkg.version });
    expect((await run(["-v"])).stdout).toBe(pkg.version);
  });

  test("no arguments outside a terminal prints help listing the commands", async () => {
    const deps = await testDeps();
    const result = await run([], () => deps);
    expect(result.exitCode).toBe(0);
    for (const command of ["login", "whoami", "logout"]) expect(result.stdout).toContain(command);
  });

  test("an unknown option fails with exit code 2", async () => {
    const result = await run(["--nope"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--help");
  });

  test("an unknown command fails with exit code 2", async () => {
    expect((await run(["dance"])).exitCode).toBe(2);
  });

  test("--password only goes with login", async () => {
    expect((await run(["whoami", "--password"])).exitCode).toBe(2);
  });

  test("serve needs --stdio, and --stdio only goes with serve", async () => {
    const serve = await run(["serve"]);
    expect(serve.exitCode).toBe(2);
    expect(serve.stderr).toMatch(/^serve needs --stdio/);
    expect((await run(["whoami", "--stdio"])).exitCode).toBe(2);
  });

  test("dispatches whoami to the command", async () => {
    const deps = await testDeps();
    const result = await run(["whoami"], () => deps);
    expect(result.exitCode).toBe(1);
    expect(deps.lines).toContain("Not signed in. Run `idle-master login`.");
  });

  test("errors are redacted before printing", async () => {
    const leak = "steamLoginSecure=abc123 eyJhbGciOi.eyJzdWIiOi.c2ln";
    const deps = await testDeps({
      createAuthSession: () => {
        throw new Error(leak);
      },
    });
    const result = await run(["login"], () => deps);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).not.toContain("abc123");
    expect(result.stderr).not.toContain("eyJhbGciOi");
  });
});
