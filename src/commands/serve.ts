import { createInterface } from "node:readline";
import { serveStdio } from "../serve/stdio.ts";
import { AppModel } from "../ui/app-model.ts";
import type { Deps } from "./deps.ts";

/**
 * `idle-master serve --stdio`: the core for the desktop app, which starts it and talks
 * to it over stdin and stdout. Nothing else may write to stdout, so `deps.out` goes to
 * stderr.
 */
export async function serveCommand(deps: Deps, version: string): Promise<number> {
  const quiet: Deps = { ...deps, out: (line) => process.stderr.write(`${line}\n`) };
  const model = await AppModel.create(quiet, { lockName: "the desktop app" });
  // A dependency that logs to the console must not break the protocol.
  const consoleLog = console.log;
  console.log = (...args: unknown[]) => console.error(...args);
  const input = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  try {
    await serveStdio(model, {
      input,
      write: (line) => process.stdout.write(`${line}\n`),
      version,
    });
  } finally {
    input.close();
    console.log = consoleLog;
  }
  return 0;
}
