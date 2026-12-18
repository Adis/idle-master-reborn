import { hostname } from "node:os";
import { type AppPaths, resolvePaths } from "../config/paths.ts";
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
  prompter: LoginPrompter;
  createAuthSession: AuthSessionFactory;
  createSteamClient: SteamClientFactory;
  fetch: Fetch;
}

export function realDeps(): Deps {
  return {
    paths: resolvePaths(),
    hostname: hostname(),
    now: () => new Date(),
    out: (line) => console.log(line),
    prompter: terminalPrompter(),
    createAuthSession,
    createSteamClient,
    fetch,
  };
}
