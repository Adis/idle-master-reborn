import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** What the app keeps between runs. The password is never part of it. */
export interface SavedSession {
  accountName: string;
  steamId: string;
  refreshToken: string;
  /** ISO time the file was last written. */
  savedAt: string;
}

interface SessionFile extends SavedSession {
  version: 1;
}

export const SESSION_FILE = "session.json";

/**
 * Unix permission bits only exist on Unix. On Windows the file inherits the access
 * rules of the user's profile folder (%APPDATA%), which other users cannot read.
 */
const UNIX_MODES = process.platform !== "win32";

export class SessionFileError extends Error {
  override name = "SessionFileError";
}

export function sessionPath(configDir: string): string {
  return join(configDir, SESSION_FILE);
}

/** Writes the session so only the current user can read it (folder 0700, file 0600). */
export async function saveSession(configDir: string, session: SavedSession): Promise<void> {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  if (UNIX_MODES) await chmod(configDir, 0o700);
  const file: SessionFile = { version: 1, ...session };
  const target = sessionPath(configDir);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  if (UNIX_MODES) await chmod(temp, 0o600);
  await rename(temp, target);
}

/** Returns null when there is no saved session. Throws SessionFileError when the file is damaged. */
export async function loadSession(configDir: string): Promise<SavedSession | null> {
  const target = sessionPath(configDir);
  let raw: string;
  try {
    raw = await readFile(target, "utf8");
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }

  // Tighten permissions if someone loosened them.
  if (UNIX_MODES) {
    const { mode } = await stat(target);
    if ((mode & 0o077) !== 0) await chmod(target, 0o600);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new SessionFileError(`The saved session in ${target} is not valid JSON.`);
  }
  if (!isSessionFile(data)) {
    throw new SessionFileError(`The saved session in ${target} is missing fields.`);
  }
  const { version: _version, ...session } = data;
  return session;
}

/** Returns true when a file was deleted. */
export async function deleteSession(configDir: string): Promise<boolean> {
  const target = sessionPath(configDir);
  try {
    await stat(target);
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
  await rm(target);
  return true;
}

function isSessionFile(value: unknown): value is SessionFile {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    isFilled(v.accountName) &&
    isFilled(v.steamId) &&
    isFilled(v.refreshToken) &&
    isFilled(v.savedAt)
  );
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}
