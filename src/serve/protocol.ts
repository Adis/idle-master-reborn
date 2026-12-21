/**
 * The messages of `idle-master serve --stdio`, shared with the desktop app.
 *
 * One JSON object per line (NDJSON). The app writes commands to stdin; the core writes
 * events to stdout. Closing stdin stops idling, tells Steam and exits.
 */
import type { IdleMode, SortOrder } from "../config/settings.ts";
import type { AppState, LogLine } from "../ui/app-model.ts";

/** Goes up by one when a change would break an app built for the old one. */
export const PROTOCOL_VERSION = 1;

/** Everything the interface shows, without the log, which comes line by line. */
export type ServeState = Omit<AppState, "log">;

export type Command =
  | { type: "start" }
  | { type: "stop" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "skip" }
  /** QR sign-in; the code to draw comes in `state.signIn`. */
  | { type: "login" }
  | { type: "cancelLogin" }
  | { type: "logout" }
  | { type: "setMode"; mode: IdleMode }
  | { type: "setSort"; sort: SortOrder }
  | { type: "setMaxGames"; maxGames: number }
  | { type: "setList"; list: "blacklist" | "whitelist"; appIds: number[] }
  | { type: "setSkipPrivateGames"; skip: boolean }
  | { type: "setVerbose"; verbose: boolean }
  /** Stops idling, tells Steam, saves statistics and exits, like closing stdin. */
  | { type: "quit" };

/** A command as sent: `id` is optional and comes back in its `result`. */
export type Request = Command & { id?: string | number };

export type Event =
  /** First line, once the state is loaded. */
  | { type: "hello"; version: string; protocol: number }
  /** The whole state, after anything in it changes. */
  | { type: "state"; state: ServeState }
  | { type: "log"; line: LogLine }
  /** Answers a command that had an `id`, once it is done. */
  | { type: "result"; id: string | number; ok: true }
  | { type: "result"; id: string | number; ok: false; error: string }
  /** A line that wasn't a command, or a command without an `id` that failed. */
  | { type: "error"; error: string }
  /** Last line: everything is stopped and saved. */
  | { type: "bye" };
