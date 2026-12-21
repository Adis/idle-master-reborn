import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireIdleLock,
  IDLE_LOCK_FILE,
  IdleLockedError,
  processIsAlive,
} from "../../src/idle/lock.ts";

const now = () => new Date("2026-12-21T10:00:00Z");
const stateDir = async () => join(await mkdtemp(join(tmpdir(), "idle-lock-")), "state");
const holderFile = async (dir: string, holder: unknown) => {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, IDLE_LOCK_FILE), JSON.stringify(holder));
};

describe("idle lock", () => {
  test("is written while held and removed on release", async () => {
    const dir = await stateDir();
    const lock = await acquireIdleLock(dir, { by: "the terminal interface", now, pid: 4242 });
    const saved = JSON.parse(await readFile(join(dir, IDLE_LOCK_FILE), "utf8"));
    expect(saved).toEqual({
      pid: 4242,
      by: "the terminal interface",
      startedAt: "2026-12-21T10:00:00.000Z",
    });
    await lock.release();
    await lock.release();
    expect(existsSync(join(dir, IDLE_LOCK_FILE))).toBe(false);
  });

  test("a second process gets a clear message naming the first", async () => {
    const dir = await stateDir();
    const first = await acquireIdleLock(dir, { by: "the desktop app", now, pid: 100 });
    const error = await acquireIdleLock(dir, {
      by: "the idle command",
      now,
      pid: 200,
      isAlive: () => true,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(IdleLockedError);
    expect(error.holder.pid).toBe(100);
    expect(error.message).toMatch(
      /^Already idling in another Idle Master \(the desktop app, process 100, since /,
    );
    expect(error.message).toMatch(/Stop it there first/);
    await first.release();
    const second = await acquireIdleLock(dir, { by: "the idle command", now, pid: 200 });
    await second.release();
  });

  test("a lock left by a process that is gone is taken over", async () => {
    const dir = await stateDir();
    await holderFile(dir, { pid: 999999, by: "the idle command", startedAt: "x" });
    const lock = await acquireIdleLock(dir, {
      by: "the terminal interface",
      now,
      pid: 300,
      isAlive: () => false,
    });
    expect(JSON.parse(await readFile(join(dir, IDLE_LOCK_FILE), "utf8")).pid).toBe(300);
    await lock.release();
  });

  test("an unreadable lock file is taken over", async () => {
    const dir = await stateDir();
    await holderFile(dir, "not a lock");
    const lock = await acquireIdleLock(dir, { by: "the terminal interface", now, pid: 300 });
    await lock.release();
    expect(existsSync(join(dir, IDLE_LOCK_FILE))).toBe(false);
  });

  test("release leaves a lock that another process has taken since", async () => {
    const dir = await stateDir();
    const lock = await acquireIdleLock(dir, { by: "a", now, pid: 300 });
    await holderFile(dir, { pid: 400, by: "b", startedAt: "x" });
    await lock.release();
    expect(JSON.parse(await readFile(join(dir, IDLE_LOCK_FILE), "utf8")).pid).toBe(400);
  });

  test("tells running processes from gone ones", () => {
    expect(processIsAlive(process.pid)).toBe(true);
    expect(processIsAlive(2 ** 22 + 12345)).toBe(false);
  });
});
