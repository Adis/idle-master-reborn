import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const IDLE_MODES = ["default", "solo", "one-then-many", "fast", "whitelist"] as const;
export type IdleMode = (typeof IDLE_MODES)[number];

export const SORT_ORDERS = ["steam", "most-drops", "least-hours", "most-hours"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/** Steam accepts up to 32 games at once. */
export const MAX_GAMES_LIMIT = 32;

export interface Settings {
  mode: IdleMode;
  /** App IDs that are never idled. */
  blacklist: number[];
  /** App IDs idled in whitelist mode. */
  whitelist: number[];
  sort: SortOrder;
  /** The most games idled at once. */
  maxGames: number;
  /** Leave out games marked private in the Steam library. */
  skipPrivateGames: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  mode: "default",
  blacklist: [],
  whitelist: [],
  sort: "steam",
  maxGames: 30,
  skipPrivateGames: true,
};

export const SETTINGS_FILE = "config.json";

export class SettingsError extends Error {
  override name = "SettingsError";
}

export function settingsPath(configDir: string): string {
  return join(configDir, SETTINGS_FILE);
}

/** Missing file or missing keys fall back to the defaults. Wrong values are an error. */
export async function loadSettings(configDir: string): Promise<Settings> {
  const target = settingsPath(configDir);
  let raw: string;
  try {
    raw = await readFile(target, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_SETTINGS };
    throw error;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new SettingsError(`${target} is not valid JSON.`);
  }
  return parseSettings(data, target);
}

export async function saveSettings(configDir: string, settings: Settings): Promise<void> {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  const target = settingsPath(configDir);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`);
  await rename(temp, target);
}

export function parseSettings(data: unknown, source = "settings"): Settings {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new SettingsError(`${source} must be a JSON object.`);
  }
  const d = data as Record<string, unknown>;
  const fail = (key: string, expected: string) =>
    new SettingsError(`In ${source}, "${key}" must be ${expected}.`);

  const settings: Settings = { ...DEFAULT_SETTINGS };
  if (d.mode !== undefined) {
    if (!isOneOf(d.mode, IDLE_MODES)) throw fail("mode", `one of ${IDLE_MODES.join(", ")}`);
    settings.mode = d.mode;
  }
  if (d.sort !== undefined) {
    if (!isOneOf(d.sort, SORT_ORDERS)) throw fail("sort", `one of ${SORT_ORDERS.join(", ")}`);
    settings.sort = d.sort;
  }
  if (d.maxGames !== undefined) {
    if (
      !Number.isInteger(d.maxGames) ||
      (d.maxGames as number) < 1 ||
      (d.maxGames as number) > MAX_GAMES_LIMIT
    ) {
      throw fail("maxGames", `a whole number from 1 to ${MAX_GAMES_LIMIT}`);
    }
    settings.maxGames = d.maxGames as number;
  }
  if (d.skipPrivateGames !== undefined) {
    if (typeof d.skipPrivateGames !== "boolean") throw fail("skipPrivateGames", "true or false");
    settings.skipPrivateGames = d.skipPrivateGames;
  }
  for (const key of ["blacklist", "whitelist"] as const) {
    if (d[key] === undefined) continue;
    const list = d[key];
    if (!Array.isArray(list) || !list.every(isAppId)) throw fail(key, "a list of app IDs");
    settings[key] = [...new Set(list)];
  }
  return settings;
}

export function isAppId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

/** "570" → 570. Anything else → null. */
export function parseAppId(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return isAppId(n) ? n : null;
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}
