import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BadgeGame } from "../steam/community/badges.ts";
import { scanBadges } from "../steam/community/scanner.ts";
import { SessionRejectedError } from "../steam/session/connection.ts";
import { loadSession } from "../steam/session/store.ts";
import { renderTable } from "../terminal/table.ts";
import type { Deps } from "./deps.ts";
import { withSteamSession } from "./steam-session.ts";

export interface GamesOptions {
  /** Also list games with no drops left. */
  all: boolean;
  /** Folder to save the raw badge pages in. */
  savePages?: string;
}

export async function gamesCommand(deps: Deps, options: GamesOptions): Promise<number> {
  const saved = await loadSession(deps.paths.config);
  if (!saved) {
    deps.out("Not signed in. Run `idle-master login`.");
    return 1;
  }

  const saveDir = options.savePages === undefined ? undefined : resolve(options.savePages);
  if (saveDir) await mkdir(saveDir, { recursive: true });

  let games: BadgeGame[];
  try {
    games = await withSteamSession(deps, saved, ({ community }) =>
      scanBadges(community, {
        onPage: (page, count) =>
          deps.out(count > 1 ? `Reading badge page ${page} of ${count}…` : "Reading badge page…"),
        ...(saveDir ? { onHtml: (name, html) => writeFile(join(saveDir, name), html) } : {}),
      }),
    );
  } catch (error) {
    if (error instanceof SessionRejectedError) {
      deps.out(error.message);
      return 1;
    }
    throw error;
  }

  if (saveDir) {
    deps.out(`Saved the raw pages to ${saveDir}. They contain your profile name and avatar.`);
  }

  const withDrops = games.filter((g) => g.cardsRemaining > 0);
  const shown = options.all ? games : withDrops;
  deps.out("");
  if (shown.length === 0) {
    deps.out(
      options.all ? "No games with trading cards found." : "No card drops left. Nothing to idle.",
    );
    return 0;
  }

  for (const line of renderTable(
    [
      { header: "Game", maxWidth: 40 },
      { header: "App ID", align: "right" },
      { header: "Hours", align: "right" },
      { header: "Drops left", align: "right" },
    ],
    shown.map((g) => [g.name, String(g.appId), g.hoursPlayed.toFixed(1), String(g.cardsRemaining)]),
  )) {
    deps.out(line);
  }

  const drops = withDrops.reduce((sum, g) => sum + g.cardsRemaining, 0);
  deps.out("");
  deps.out(`${plural(withDrops.length, "game")} with ${plural(drops, "card drop")} left.`);
  return 0;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
