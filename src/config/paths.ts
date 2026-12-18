import { homedir } from "node:os";
import { posix, win32 } from "node:path";

/** Where the app keeps its files. */
export interface AppPaths {
  /** Settings and the saved Steam session. */
  config: string;
  /** Statistics and logs. */
  state: string;
}

const APP_DIR = "idle-master";

type Env = Record<string, string | undefined>;

/**
 * Linux and other Unix systems follow the XDG base directory spec:
 * `$XDG_CONFIG_HOME/idle-master` and `$XDG_STATE_HOME/idle-master`.
 * Windows uses `%APPDATA%\idle-master` and `%LOCALAPPDATA%\idle-master`.
 */
export function resolvePaths(
  env: Env = process.env,
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): AppPaths {
  if (platform === "win32") {
    const { join, isAbsolute } = win32;
    const dir = (value: string | undefined, fallback: string) =>
      value && isAbsolute(value) ? value : fallback;
    return {
      config: join(dir(env.APPDATA, join(home, "AppData", "Roaming")), APP_DIR),
      state: join(dir(env.LOCALAPPDATA, join(home, "AppData", "Local")), APP_DIR),
    };
  }

  const { join } = posix;
  // An XDG variable counts only when it is set to an absolute path.
  const dir = (value: string | undefined, fallback: string) =>
    value?.startsWith("/") ? value : fallback;
  return {
    config: join(dir(env.XDG_CONFIG_HOME, join(home, ".config")), APP_DIR),
    state: join(dir(env.XDG_STATE_HOME, join(home, ".local", "state")), APP_DIR),
  };
}
