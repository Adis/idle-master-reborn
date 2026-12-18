#!/usr/bin/env bun
import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };
import { type Deps, realDeps } from "./commands/deps.ts";
import { gamesCommand } from "./commands/games.ts";
import { loginCommand } from "./commands/login.ts";
import { logoutCommand } from "./commands/logout.ts";
import { whoamiCommand } from "./commands/whoami.ts";
import { resolvePaths } from "./config/paths.ts";
import { redact } from "./steam/session/token.ts";
import { hideDependencyWarnings } from "./terminal/warnings.ts";

export const VERSION: string = pkg.version;

const HELP = `idle-master ${VERSION}
Idle Steam games for trading card drops, from the terminal.

Usage:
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
  logout          Delete the saved session

Options:
  -v, --version   Print the version and exit
  -h, --help      Print this help and exit
      --paths     Print where settings and logs are kept

The interactive interface arrives in a later milestone.`;

export interface CliResult {
  exitCode: number;
  stdout?: string;
  stderr?: string;
}

const COMMANDS = ["login", "whoami", "games", "logout"] as const;
type Command = (typeof COMMANDS)[number];

export async function run(argv: string[], deps: () => Deps = realDeps): Promise<CliResult> {
  let values: {
    version?: boolean;
    help?: boolean;
    paths?: boolean;
    password?: boolean;
    all?: boolean;
    "save-pages"?: string;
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
    return { exitCode: 0, stdout: `config: ${paths.config}\nstate:  ${paths.state}` };
  }

  const [command, ...rest] = positionals;
  if (command === undefined) return { exitCode: 0, stdout: HELP };
  if (!isCommand(command)) return usageError(`Unknown command '${command}'`);
  if (rest.length > 0) return usageError(`Unexpected argument '${rest[0]}'`);
  if (values.password && command !== "login") return usageError("--password only goes with login");
  if ((values.all || values["save-pages"] !== undefined) && command !== "games") {
    return usageError("--all and --save-pages only go with games");
  }

  try {
    const d = deps();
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
      case "logout":
        return { exitCode: await logoutCommand(d) };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, stderr: redact(message) };
  }
}

function isCommand(value: string): value is Command {
  return (COMMANDS as readonly string[]).includes(value);
}

function usageError(message: string): CliResult {
  return { exitCode: 2, stderr: `${message}\nRun "idle-master --help" for usage.` };
}

if (import.meta.main) {
  hideDependencyWarnings();
  const result = await run(process.argv.slice(2));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  // steam-user can keep sockets open after logOff; exit explicitly.
  process.exit(result.exitCode);
}
