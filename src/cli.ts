import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };
import { type Deps, realDeps } from "./commands/deps.ts";
import { gamesCommand } from "./commands/games.ts";
import { idleCommand } from "./commands/idle.ts";
import { loginCommand } from "./commands/login.ts";
import { logoutCommand } from "./commands/logout.ts";
import {
  configCommand,
  LIST_ACTIONS,
  type ListAction,
  listCommand,
  UsageError,
} from "./commands/settings.ts";
import { statsCommand } from "./commands/stats.ts";
import { whoamiCommand } from "./commands/whoami.ts";
import { resolvePaths } from "./config/paths.ts";
import { IDLE_MODES, type IdleMode } from "./config/settings.ts";
import { logFilePath } from "./logging/log-file.ts";
import { redact } from "./steam/session/token.ts";

export const VERSION: string = pkg.version;

const HELP = `idle-master ${VERSION}
Idle Steam games for trading card drops, from the terminal.

Usage:
  idle-master             Open the interactive interface (in a terminal)
  idle-master <command> [options]

Commands:
  login           Sign in by scanning a QR code with the Steam mobile app
  login --password
                  Sign in with account name, password and Steam Guard
  whoami          Show the signed-in account and check the connection
  games           List games with card drops left
  games --all     Also list games with no drops left
  games --save-pages <folder>
                  Also save the raw badge pages, for test samples
  idle            Idle games until every card has dropped (Ctrl+C stops)
  idle --mode <mode>
                  Use another mode for this run: ${IDLE_MODES.join(", ")}
  blacklist add|remove <appid>… | <name>
                  Games never to idle (names come from the last scan)
  blacklist list
  whitelist add|remove <appid>… | <name>
                  Games for whitelist mode
  whitelist list
  config          Show the settings and where they are kept
  stats           Show time idled and cards dropped, all time
  logout          Delete the saved session
  serve --stdio   Run for an app: JSON commands on stdin, JSON events on
                  stdout, one per line. Closing stdin stops and exits.

Options:
  -v, --version   Print the version and exit
  -h, --help      Print this help and exit
      --paths     Print where settings, statistics and the log are kept

Settings live in config.json in the config folder (see --paths).`;

export interface CliResult {
  exitCode: number;
  stdout?: string;
  stderr?: string;
}

const COMMANDS = [
  "login",
  "whoami",
  "games",
  "idle",
  "blacklist",
  "whitelist",
  "config",
  "stats",
  "logout",
  "serve",
] as const;
type Command = (typeof COMMANDS)[number];

export async function run(argv: string[], deps: () => Deps = realDeps): Promise<CliResult> {
  let values: {
    version?: boolean;
    help?: boolean;
    paths?: boolean;
    password?: boolean;
    all?: boolean;
    "save-pages"?: string;
    mode?: string;
    stdio?: boolean;
  };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      options: {
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
        paths: { type: "boolean" },
        password: { type: "boolean" },
        all: { type: "boolean" },
        "save-pages": { type: "string" },
        mode: { type: "string" },
        stdio: { type: "boolean" },
      },
      strict: true,
      allowPositionals: true,
    }));
  } catch (error) {
    return usageError(error instanceof Error ? error.message : String(error));
  }

  if (values.version) return { exitCode: 0, stdout: VERSION };
  if (values.help) return { exitCode: 0, stdout: HELP };
  if (values.paths) {
    const paths = resolvePaths();
    return {
      exitCode: 0,
      stdout: `config: ${paths.config}\nstate:  ${paths.state}\nlog:    ${logFilePath(paths.state)}`,
    };
  }

  const [command, ...rest] = positionals;
  if (command === undefined) {
    const d = deps();
    if (!d.interactive) return { exitCode: 0, stdout: HELP };
    try {
      // Loaded only here, so plain commands never load the interface library.
      const { runInterface } = await import("./ui/run.tsx");
      return { exitCode: await runInterface(d) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      d.logFile(`Error: ${message}`);
      return { exitCode: 1, stderr: redact(message) };
    }
  }
  if (!isCommand(command)) return usageError(`Unknown command '${command}'`);
  const takesArgs = command === "blacklist" || command === "whitelist";
  if (!takesArgs && rest.length > 0) return usageError(`Unexpected argument '${rest[0]}'`);
  let listAction: ListAction | undefined;
  if (takesArgs) {
    const [action] = rest;
    if (!isListAction(action)) {
      return usageError(`Use '${command} add', '${command} remove' or '${command} list'`);
    }
    listAction = action;
  }
  if (values.mode !== undefined) {
    if (command !== "idle") return usageError("--mode only goes with idle");
    if (!isIdleMode(values.mode)) {
      return usageError(`Unknown mode '${values.mode}'. Modes: ${IDLE_MODES.join(", ")}`);
    }
  }
  if (values.password && command !== "login") return usageError("--password only goes with login");
  if ((values.all || values["save-pages"] !== undefined) && command !== "games") {
    return usageError("--all and --save-pages only go with games");
  }

  if (values.stdio && command !== "serve") return usageError("--stdio only goes with serve");
  if (command === "serve" && !values.stdio) return usageError("serve needs --stdio");

  const d = deps();
  try {
    switch (command) {
      case "login":
        return { exitCode: await loginCommand(d, { password: values.password === true }) };
      case "whoami":
        return { exitCode: await whoamiCommand(d) };
      case "games":
        return {
          exitCode: await gamesCommand(d, {
            all: values.all === true,
            ...(values["save-pages"] !== undefined ? { savePages: values["save-pages"] } : {}),
          }),
        };
      case "idle":
        return {
          exitCode: await idleCommand(d, values.mode ? { mode: values.mode as IdleMode } : {}),
        };
      case "blacklist":
      case "whitelist":
        return {
          exitCode: await listCommand(d, command, listAction as ListAction, rest.slice(1)),
        };
      case "config":
        return { exitCode: await configCommand(d) };
      case "stats":
        return { exitCode: await statsCommand(d) };
      case "logout":
        return { exitCode: await logoutCommand(d) };
      case "serve": {
        // Loaded only here, so other commands never load it.
        const { serveCommand } = await import("./commands/serve.ts");
        return { exitCode: await serveCommand(d, VERSION) };
      }
    }
  } catch (error) {
    if (error instanceof UsageError) return usageError(error.message);
    const message = error instanceof Error ? error.message : String(error);
    d.logFile(`Error in ${command}: ${message}`);
    return { exitCode: 1, stderr: redact(message) };
  }
}

function isCommand(value: string): value is Command {
  return (COMMANDS as readonly string[]).includes(value);
}

function isListAction(value: string | undefined): value is ListAction {
  return (LIST_ACTIONS as readonly (string | undefined)[]).includes(value);
}

function isIdleMode(value: string): value is IdleMode {
  return (IDLE_MODES as readonly string[]).includes(value);
}

function usageError(message: string): CliResult {
  return { exitCode: 2, stderr: `${message}\nRun "idle-master --help" for usage.` };
}
