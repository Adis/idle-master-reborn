import { type IdleMode, loadSettings } from "../config/settings.ts";
import { describeEvent } from "../idle/describe.ts";
import { runEngine } from "../idle/engine.ts";
import { rememberGames } from "../idle/known-games.ts";
import { acquireIdleLock, type IdleLock, IdleLockedError } from "../idle/lock.ts";
import { steamEngineDeps } from "../idle/steam-engine.ts";
import { describeTotals, StatsTracker } from "../stats/stats.ts";
import { NotSignedInError } from "../steam/community/scanner.ts";
import { SessionRejectedError } from "../steam/session/connection.ts";
import { loadSession } from "../steam/session/store.ts";
import type { Deps } from "./deps.ts";
import { withSteamSession } from "./steam-session.ts";

export interface IdleOptions {
  /** Overrides the mode from the settings for this run. */
  mode?: IdleMode;
}

export async function idleCommand(deps: Deps, options: IdleOptions = {}): Promise<number> {
  const saved = await loadSession(deps.paths.config);
  if (!saved) {
    deps.out("Not signed in. Run `idle-master login`.");
    return 1;
  }
  const settings = await loadSettings(deps.paths.config);
  if (options.mode) settings.mode = options.mode;
  if (settings.mode === "whitelist" && settings.whitelist.length === 0) {
    deps.out("The whitelist is empty. Add games with `idle-master whitelist add <appid>`.");
    return 1;
  }

  const stats = await StatsTracker.open(deps.paths.state);
  let lock: IdleLock;
  try {
    lock = await acquireIdleLock(deps.paths.state, { by: "the idle command", now: deps.now });
  } catch (error) {
    if (error instanceof IdleLockedError) {
      deps.out(error.message);
      return 1;
    }
    throw error;
  }

  const log = (message: string) => {
    deps.out(`[${clockTime(deps.now())}] ${message}`);
    deps.logFile(message);
  };
  const controller = new AbortController();
  const removeInterrupt = deps.onInterrupt(() => {
    log("Stopping… press Ctrl+C again to quit at once.");
    controller.abort();
  });

  try {
    await withSteamSession(deps, saved, async (session) => {
      const { connected } = session;
      log(`Signed in as ${connected.personaName ?? connected.steamId}. Mode: ${settings.mode}.`);
      await runEngine(
        settings,
        steamEngineDeps(deps, session, {
          getSettings: () => settings,
          log,
          onGames: (games) => void rememberGames(deps.paths.state, games).catch(() => {}),
          emit: (event) => {
            stats.onEvent(event);
            const line = describeEvent(event);
            if (line !== null) log(line);
          },
        }),
        controller.signal,
      );
    });
  } catch (error) {
    if (error instanceof SessionRejectedError || error instanceof NotSignedInError) {
      log(error.message);
      return 1;
    }
    throw error;
  } finally {
    removeInterrupt();
    await stats.flush();
    await lock.release();
  }
  if (stats.run.idledMs > 0) log(describeTotals("This run", stats.run));
  return 0;
}

export function clockTime(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
