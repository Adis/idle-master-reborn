import { describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deleteSession,
  loadSession,
  type SavedSession,
  SessionFileError,
  saveSession,
  sessionPath,
} from "../../src/steam/session/store.ts";

const session: SavedSession = {
  accountName: "alice",
  steamId: "76561198000000001",
  refreshToken: "token",
  savedAt: "2026-12-18T00:00:00.000Z",
};

async function configDir() {
  return join(await mkdtemp(join(tmpdir(), "idle-master-store-")), "config");
}

describe("session store", () => {
  test("round trips a session", async () => {
    const dir = await configDir();
    await saveSession(dir, session);
    expect(await loadSession(dir)).toEqual(session);
  });

  test("returns null when nothing is saved", async () => {
    expect(await loadSession(await configDir())).toBeNull();
  });

  test.skipIf(process.platform === "win32")(
    "only the owner can read the folder and file",
    async () => {
      const dir = await configDir();
      await saveSession(dir, session);
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(sessionPath(dir))).mode & 0o777).toBe(0o600);
    },
  );

  test.skipIf(process.platform === "win32")(
    "tightens a file whose permissions were loosened",
    async () => {
      const dir = await configDir();
      await saveSession(dir, session);
      await chmod(sessionPath(dir), 0o644);
      await loadSession(dir);
      expect((await stat(sessionPath(dir))).mode & 0o777).toBe(0o600);
    },
  );

  test("a damaged file is an error, not a silent sign-out", async () => {
    const dir = await configDir();
    await mkdir(dir, { recursive: true });
    await writeFile(sessionPath(dir), "{not json");
    await expect(loadSession(dir)).rejects.toBeInstanceOf(SessionFileError);
    await writeFile(sessionPath(dir), JSON.stringify({ version: 1, accountName: "alice" }));
    await expect(loadSession(dir)).rejects.toBeInstanceOf(SessionFileError);
  });

  test("delete reports whether there was a session", async () => {
    const dir = await configDir();
    expect(await deleteSession(dir)).toBe(false);
    await saveSession(dir, session);
    expect(await deleteSession(dir)).toBe(true);
    expect(await loadSession(dir)).toBeNull();
  });
});
