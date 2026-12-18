import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogFile } from "../src/logging/log-file.ts";

const at = () => new Date("2026-12-18T10:00:00.000Z");

describe("log file", () => {
  test("appends timestamped lines and creates the folder", async () => {
    const path = join(
      await mkdtemp(join(tmpdir(), "idle-master-log-")),
      "state",
      "idle-master.log",
    );
    const log = new LogFile(path, 1024, at);
    log.write("one");
    log.write("two");
    expect(await readFile(path, "utf8")).toBe(
      "2026-12-18T10:00:00.000Z one\n2026-12-18T10:00:00.000Z two\n",
    );
  });

  test("never writes tokens or cookies", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "idle-master-log-")), "idle-master.log");
    new LogFile(path, 1024, at).write("Cookie steamLoginSecure=abc; token eyJa.eyJb.c");
    const text = await readFile(path, "utf8");
    expect(text).not.toContain("abc");
    expect(text).toContain("[token]");
  });

  test("rotates to .1 when it gets too big, keeping one old file", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "idle-master-log-")), "idle-master.log");
    const log = new LogFile(path, 100, at);
    for (let i = 0; i < 10; i++) log.write(`line ${i} ${"x".repeat(20)}`);
    const current = await readFile(path, "utf8");
    const old = await readFile(`${path}.1`, "utf8");
    expect(current.length).toBeLessThanOrEqual(100);
    expect(current).toContain("line 9");
    expect(old).toContain("line 8");
    expect(old).not.toContain("line 7");
  });

  test("a log that can't be written is ignored", () => {
    expect(() => new LogFile("/proc/nope/idle-master.log").write("x")).not.toThrow();
  });
});
