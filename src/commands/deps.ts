import { hostname } from "node:os";
import { type AppPaths, resolvePaths } from "../config/paths.ts";
import { type Clock, systemClock } from "../idle/clock.ts";
import { LogFile, logFilePath } from "../logging/log-file.ts";
import type { Fetch } from "../steam/community/web.ts";
import { createSteamClient, type SteamClientFactory } from "../steam/session/connection.ts";
import {
  type AuthSessionFactory,
  createAuthSession,
  type LoginPrompter,
} from "../steam/session/login.ts";
import { terminalPrompter } from "../terminal/prompter.ts";

/** Everything a command touches outside itself, so tests can swap it. */
export interface Deps {
  paths: AppPaths;
  hostname: string;
  now: () => Date;
  out: (line: string) => void;
  /** Adds a line to the log file. */
  logFile: (line: string) => void;
  prompter: LoginPrompter;
  createAuthSession: AuthSessionFactory;
  createSteamClient: SteamClientFactory;
  fetch: Fetch;
  clock: Clock;
  random: () => number;
  /** True when both input and output are a terminal, so the interface can open. */
  interactive: boolean;
  /**
   * Runs `handler` on the first Ctrl+C; a second one quits at once. Returns a function
   * that removes the handler.
   */
  onInterrupt: (handler: () => void) => () => void;
}

export function realDeps(): Deps {
  const paths = resolvePaths();
  const log = new LogFile(logFilePath(paths.state));
  return {
    paths,
    logFile: (line) => log.write(line),
    hostname: hostname(),
    now: () => new Date(),
    out: (line) => console.log(line),
    prompter: terminalPrompter(),
    createAuthSession,
    createSteamClient,
    fetch,
    clock: systemClock,
    random: Math.random,
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    onInterrupt: (handler) => {
      let pressed = false;
      const onSigint = () => {
        if (pressed) process.exit(130);
        pressed = true;
        handler();
      };
      process.on("SIGINT", onSigint);
      return () => process.off("SIGINT", onSigint);
    },
  };
}
