#!/usr/bin/env bun
import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };
import { resolvePaths } from "./config/paths.ts";

export const VERSION: string = pkg.version;

const HELP = `idle-master ${VERSION}
Idle Steam games for trading card drops, from a Linux terminal.

Usage:
  idle-master [options]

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

export function run(argv: string[]): CliResult {
  let values: { version?: boolean; help?: boolean; paths?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
        paths: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 2, stderr: `${message}\nRun "idle-master --help" for usage.` };
  }

  if (values.version) {
    return { exitCode: 0, stdout: VERSION };
  }
  if (values.paths) {
    const paths = resolvePaths();
    return { exitCode: 0, stdout: `config: ${paths.config}\nstate:  ${paths.state}` };
  }
  return { exitCode: 0, stdout: HELP };
}

if (import.meta.main) {
  const result = run(process.argv.slice(2));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.exitCode;
}
