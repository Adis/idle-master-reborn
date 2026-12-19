import { printSkipped } from "../commands/games.ts";
import { IDLE_MODES, MAX_GAMES_LIMIT, SORT_ORDERS, settingsPath } from "../config/settings.ts";
import { describeAppIds, type KnownGame, resolveAppIds, searchKey } from "../idle/known-games.ts";
import { describeTotals, StatsTracker } from "../stats/stats.ts";
import { renderTable } from "../terminal/table.ts";
import type { AppModel } from "./app-model.ts";

export interface CommandSpec {
  name: string;
  /** Shown after the name in help and completions. */
  args?: string;
  help: string;
  /** Values the first argument can take, for completion. */
  values?: readonly string[];
}

export const COMMANDS: readonly CommandSpec[] = [
  { name: "start", help: "Start idling" },
  { name: "pause", help: "Stop telling Steam you play, for now (p)" },
  { name: "resume", help: "Continue idling (p)" },
  { name: "skip", help: "Move the current game to the end of the queue (s)" },
  { name: "mode", args: "<mode>", help: "Change the idle mode", values: IDLE_MODES },
  { name: "sort", args: "<order>", help: "Change the order games idle in", values: SORT_ORDERS },
  { name: "max", args: "<1-32>", help: "Most games idled at once" },
  {
    name: "blacklist",
    args: "[add|remove|list]",
    help: "Games never to idle; alone, opens a picker",
    values: ["add", "remove", "list"],
  },
  {
    name: "whitelist",
    args: "[add|remove|list]",
    help: "Games for whitelist mode; alone, opens a picker",
    values: ["add", "remove", "list"],
  },
  {
    name: "private",
    args: "<on|off>",
    help: "Skip games marked private in Steam",
    values: ["on", "off"],
  },
  { name: "verbose", help: "Full game lists in the log, or short ones again (v)" },
  { name: "games", help: "Games with drops left, from the last scan" },
  { name: "stats", help: "Time idled and cards dropped" },
  { name: "settings", help: "All settings and where they are kept" },
  { name: "login", help: "Sign in with a QR code" },
  { name: "logout", help: "Sign out and delete the saved session" },
  { name: "help", help: "This list" },
  { name: "quit", help: "Stop idling and quit (q)" },
];

/** What completion knows besides the commands: game names and the lists. */
export interface CompletionContext {
  games: readonly KnownGame[];
  blacklist: readonly number[];
  whitelist: readonly number[];
}

/** Commands, values and game names that match what is typed so far. */
export function suggestions(input: string, context?: CompletionContext): string[] {
  if (!input.startsWith("/")) return [];
  const [name = "", ...rest] = input.slice(1).split(" ");
  if (rest.length === 0) {
    return COMMANDS.filter((c) => c.name.startsWith(name)).map(
      (c) => `/${c.name}${c.args ? ` ${c.args}` : ""}`,
    );
  }
  const spec = COMMANDS.find((c) => c.name === name);
  if (!spec?.values) return [];
  if (rest.length === 1) {
    const typed = rest[0] ?? "";
    return spec.values.filter((v) => v.startsWith(typed)).map((v) => `/${name} ${v}`);
  }
  const action = rest[0];
  if (context && (name === "blacklist" || name === "whitelist")) {
    if (action !== "add" && action !== "remove") return [];
    const typed = searchKey(rest.slice(1).join(" "));
    const onList = new Set(context[name]);
    return context.games
      .filter((g) => (action === "add" ? !onList.has(g.appId) : onList.has(g.appId)))
      .filter((g) => searchKey(g.name).startsWith(typed))
      .map((g) => `/${name} ${action} ${g.name}`);
  }
  return [];
}

/** What Tab turns the input into: the longest common start of all matches. */
export function complete(input: string, context?: CompletionContext): string {
  // Command suggestions carry their argument hint ("/max <1-32>"); game names are whole.
  const naming = input.split(" ").length > 2;
  const matches = suggestions(input, context).map((s) => (naming ? s : s.replace(/ [<[].*$/, "")));
  if (matches.length === 0) return input;
  if (matches.length === 1) return `${matches[0]} `;
  let prefix = matches[0] ?? input;
  for (const match of matches) {
    while (!match.toLowerCase().startsWith(prefix.toLowerCase())) prefix = prefix.slice(0, -1);
  }
  return prefix.length > input.length ? prefix : input;
}

export type CommandResult = "quit" | { pick: "blacklist" | "whitelist" } | undefined;

/**
 * Runs one typed line. Returns "quit" when the user asked to quit (the caller confirms),
 * or which list to open the picker for.
 */
export async function runCommand(app: AppModel, input: string): Promise<CommandResult> {
  const result = await dispatch(app, input);
  if (result === "quit") return "quit";
  if (typeof result === "object" && result !== null && "pick" in result) {
    return result as CommandResult;
  }
  return undefined;
}

async function dispatch(app: AppModel, input: string): Promise<unknown> {
  const line = input.trim();
  if (line === "") return;
  if (!line.startsWith("/")) {
    app.log("Commands start with /. Type /help for the list.", "dim");
    return;
  }
  const [name = "", ...args] = line.slice(1).split(/\s+/);
  const matches = COMMANDS.filter((c) => c.name.startsWith(name));
  const spec = COMMANDS.find((c) => c.name === name) ?? (matches.length === 1 ? matches[0] : null);
  if (!spec) {
    app.log(
      matches.length > 1
        ? `/${name} could be ${matches.map((c) => `/${c.name}`).join(" or ")}.`
        : `Unknown command /${name}. Type /help for the list.`,
      "warn",
    );
    return;
  }
  const settings = app.getState().settings;

  switch (spec.name) {
    case "start":
      return app.start();
    case "pause":
      return app.pause();
    case "resume":
      return app.resume();
    case "skip":
      return app.skip();
    case "quit":
      return "quit";
    case "login":
      return app.login();
    case "logout":
      return app.logout();
    case "verbose":
      return app.toggleVerbose();
    case "help":
      app.print([
        "",
        ...COMMANDS.map((c) => `  /${c.name}${c.args ? ` ${c.args}` : ""}`.padEnd(30) + c.help),
        "",
        "  Keys when the input line is empty: p pause/resume, s skip, v verbose, q quit.",
        "",
      ]);
      return;
    case "mode": {
      const mode = IDLE_MODES.find((m) => m === args[0]);
      if (!mode) return app.log(`Modes: ${IDLE_MODES.join(", ")}. Now: ${settings.mode}.`, "warn");
      if (mode === "whitelist" && settings.whitelist.length === 0) {
        return app.log("The whitelist is empty. Add games with /whitelist add <appid>.", "warn");
      }
      return app.setMode(mode);
    }
    case "sort": {
      const sort = SORT_ORDERS.find((s) => s === args[0]);
      if (!sort)
        return app.log(`Orders: ${SORT_ORDERS.join(", ")}. Now: ${settings.sort}.`, "warn");
      return app.setSort(sort);
    }
    case "max": {
      const n = Number(args[0]);
      if (!Number.isInteger(n) || n < 1 || n > MAX_GAMES_LIMIT) {
        return app.log(
          `Give a number from 1 to ${MAX_GAMES_LIMIT}. Now: ${settings.maxGames}.`,
          "warn",
        );
      }
      return app.setMaxGames(n);
    }
    case "blacklist":
    case "whitelist":
      return editList(app, spec.name, args);
    case "games":
      return showGames(app);
    case "private": {
      const value = args[0];
      if (value !== "on" && value !== "off") {
        return app.log(
          `Use /private on or /private off. Now: ${settings.skipPrivateGames ? "on" : "off"}.`,
          "warn",
        );
      }
      return app.updateSettings(
        { skipPrivateGames: value === "on" },
        value === "on" ? "Private games are skipped." : "Private games are idled too.",
      );
    }
    case "stats":
      return showStats(app);
    case "settings":
      app.print([
        "",
        `  Settings file: ${settingsPath(appConfigDir(app))}`,
        `  mode       ${settings.mode}`,
        `  sort       ${settings.sort}`,
        `  maxGames   ${settings.maxGames}`,
        `  blacklist  ${describeAppIds(settings.blacklist, app.getState().knownGames) || "(empty)"}`,
        `  whitelist  ${describeAppIds(settings.whitelist, app.getState().knownGames) || "(empty)"}`,
        `  skipPrivateGames  ${settings.skipPrivateGames}`,
        "",
      ]);
      return;
  }
}

async function editList(app: AppModel, list: "blacklist" | "whitelist", args: string[]) {
  const [action, ...rest] = args;
  const { settings, knownGames } = app.getState();
  const current = settings[list];
  if (action === undefined) return { pick: list };
  if (action === "list") {
    app.log(
      current.length === 0
        ? `The ${list} is empty.`
        : `${list}: ${describeAppIds(current, knownGames)}`,
    );
    return;
  }
  if (action !== "add" && action !== "remove") {
    app.log(`Use /${list} alone for the picker, or /${list} add, remove or list.`, "warn");
    return;
  }
  if (rest.length === 0) {
    return app.log(`Give app IDs or a game name: /${list} ${action} 570`, "warn");
  }
  const onList = new Set(current);
  const resolved = resolveAppIds(
    rest,
    action === "remove" ? knownGames.filter((g) => onList.has(g.appId)) : knownGames,
  );
  if ("error" in resolved) return app.log(resolved.error, "warn");
  const next = new Set(current);
  for (const id of resolved.ids) {
    if (action === "add") next.add(id);
    else next.delete(id);
  }
  const what = describeAppIds(resolved.ids, knownGames);
  const verb = action === "add" ? `Added ${what} to` : `Removed ${what} from`;
  await app.updateSettings({ [list]: [...next] }, `${verb} the ${list}.`);
}

function showGames(app: AppModel) {
  const { lastScan: games, skipped } = app.getState();
  if (games === null) return app.log("No scan yet. Games show up once idling starts.", "dim");
  if (games.length === 0) return app.log("No games with drops left.", "dim");
  app.print([
    "",
    ...renderTable(
      [
        { header: "Game", maxWidth: 40 },
        { header: "App ID", align: "right" },
        { header: "Hours", align: "right" },
        { header: "Drops left", align: "right" },
      ],
      games.map((g) => [
        g.name,
        String(g.appId),
        g.hoursPlayed.toFixed(1),
        String(g.cardsRemaining),
      ]),
    ).map((l) => `  ${l}`),
    "",
  ]);
  if (skipped.length > 0) {
    const lines: string[] = [];
    printSkipped((line) => lines.push(`  ${line}`), skipped);
    app.print([...lines.slice(1), ""]);
  }
}

async function showStats(app: AppModel) {
  const { run, allTime } = app.getState();
  const all = allTime ?? (await StatsTracker.peek(appStateDir(app)));
  app.print([
    "",
    `  ${describeTotals("This run", run)}`,
    `  ${describeTotals(`All time (${all.runs} run${all.runs === 1 ? "" : "s"})`, all)}`,
    "",
  ]);
}

function appConfigDir(app: AppModel): string {
  return app.paths.config;
}

function appStateDir(app: AppModel): string {
  return app.paths.state;
}
