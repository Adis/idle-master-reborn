import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Held in the state folder while a process idles, so only one idles per account. */
export const IDLE_LOCK_FILE = "idle.lock";

export interface LockHolder {
  pid: number;
  /** Which interface holds it, such as "terminal" or "desktop". */
  by: string;
  startedAt: string;
}

export class IdleLockedError extends Error {
  constructor(readonly holder: LockHolder) {
    super(
      `Already idling in another Idle Master (${holder.by}, process ${holder.pid}, since ${describeTime(holder.startedAt)}). Stop it there first: two at once would knock each other off Steam.`,
    );
    this.name = "IdleLockedError";
  }
}

export interface IdleLock {
  /** Removes the lock file. Safe to call more than once. */
  release(): Promise<void>;
}

export interface LockOptions {
  by: string;
  now: () => Date;
  pid?: number;
  /** Whether a process is still running; swapped in tests. */
  isAlive?: (pid: number) => boolean;
}

/**
 * Takes the idle lock, or throws IdleLockedError when another running process has it.
 * A lock left by a process that is gone is taken over.
 */
export async function acquireIdleLock(stateDir: string, options: LockOptions): Promise<IdleLock> {
  const pid = options.pid ?? process.pid;
  const isAlive = options.isAlive ?? processIsAlive;
  const path = join(stateDir, IDLE_LOCK_FILE);
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const holder: LockHolder = { pid, by: options.by, startedAt: options.now().toISOString() };

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await writeFile(path, `${JSON.stringify(holder)}\n`, { flag: "wx", mode: 0o600 });
      return ownLock(path, pid);
    } catch (error) {
      if (!isCode(error, "EEXIST")) throw error;
    }
    const current = await readHolder(path);
    if (current === undefined) continue; // removed meanwhile: try again
    if (current !== null && current.pid === pid) return ownLock(path, pid);
    if (current !== null && isAlive(current.pid)) throw new IdleLockedError(current);
    // Left by a process that is gone, or unreadable: take it over.
    await unlink(path).catch((error) => {
      if (!isCode(error, "ENOENT")) throw error;
    });
  }
  throw new Error(`Could not take the idle lock at ${path}.`);
}

function ownLock(path: string, pid: number): IdleLock {
  let released = false;
  return {
    async release() {
      if (released) return;
      released = true;
      // Only remove it if it is still ours.
      const current = await readHolder(path);
      if (current?.pid === pid) await unlink(path).catch(() => {});
    },
  };
}

/** The holder, null when the file can't be read as one, undefined when there is no file. */
async function readHolder(path: string): Promise<LockHolder | null | undefined> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (isCode(error, "ENOENT")) return undefined;
    throw error;
  }
  try {
    const data = JSON.parse(text);
    if (typeof data?.pid === "number" && Number.isInteger(data.pid) && data.pid > 0) {
      return {
        pid: data.pid,
        by: typeof data.by === "string" ? data.by : "unknown",
        startedAt: typeof data.startedAt === "string" ? data.startedAt : "",
      };
    }
  } catch {}
  return null;
}

export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return isCode(error, "EPERM");
  }
}

function describeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "an unknown time";
  return date.toLocaleString();
}

function isCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}
