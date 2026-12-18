#!/usr/bin/env bun
/**
 * The program's entry point. It is a file of its own because `import.meta.main` is false
 * in compiled Windows binaries, so cli.ts can't tell whether it is the entry point there.
 */
import { run } from "./cli.ts";
import { hideDependencyWarnings } from "./terminal/warnings.ts";

hideDependencyWarnings();
const result = await run(process.argv.slice(2));
if (result.stdout) console.log(result.stdout);
if (result.stderr) console.error(result.stderr);
// steam-user can keep sockets open after logOff; exit explicitly.
process.exit(result.exitCode);
