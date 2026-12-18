import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { redact } from "../steam/session/token.ts";

export const LOG_FILE = "idle-master.log";
export const LOG_MAX_BYTES = 1024 * 1024;

export function logFilePath(stateDir: string): string {
  return join(stateDir, LOG_FILE);
}

/**
 * Appends lines to a log file. When it passes `maxBytes` it becomes `<name>.1`, replacing
 * the previous old file. Tokens and cookies are redacted. Writing never throws: a log
 * that can't be written must not stop idling.
 */
export class LogFile {
  #size: number | null = null;

  constructor(
    readonly path: string,
    private readonly maxBytes = LOG_MAX_BYTES,
    private readonly now: () => Date = () => new Date(),
  ) {}

  write(message: string): void {
    try {
      if (this.#size === null) {
        mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
        this.#size = sizeOf(this.path);
      }
      const line = `${this.now().toISOString()} ${redact(message)}\n`;
      if (this.#size > 0 && this.#size + Buffer.byteLength(line) > this.maxBytes) {
        renameSync(this.path, `${this.path}.1`);
        this.#size = 0;
      }
      appendFileSync(this.path, line, { mode: 0o600 });
      this.#size += Buffer.byteLength(line);
    } catch {
      // Ignore: see above.
    }
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
