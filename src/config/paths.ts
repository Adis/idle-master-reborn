import { homedir } from "node:os";
import { join } from "node:path";

/** Where the app keeps its files, following the XDG base directory spec. */
export interface AppPaths {
  /** Settings and the saved Steam session: `$XDG_CONFIG_HOME/idle-master`. */
  config: string;
  /** Statistics and logs: `$XDG_STATE_HOME/idle-master`. */
  state: string;
}

const APP_DIR = "idle-master";

type Env = Record<string, string | undefined>;

/** An XDG variable counts only when it is set to an absolute path. */
function xdgDir(value: string | undefined, fallback: string): string {
  return value?.startsWith("/") ? value : fallback;
}

export function resolvePaths(env: Env = process.env, home: string = homedir()): AppPaths {
  return {
    config: join(xdgDir(env.XDG_CONFIG_HOME, join(home, ".config")), APP_DIR),
    state: join(xdgDir(env.XDG_STATE_HOME, join(home, ".local", "state")), APP_DIR),
  };
}
