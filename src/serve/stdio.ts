import {
  IDLE_MODES,
  type IdleMode,
  isAppId,
  MAX_GAMES_LIMIT,
  SORT_ORDERS,
  type SortOrder,
} from "../config/settings.ts";
import type { AppModel } from "../ui/app-model.ts";
import { type Command, type Event, PROTOCOL_VERSION, type Request } from "./protocol.ts";

export interface StdioOptions {
  /** Lines from stdin. Ends when stdin closes. */
  input: AsyncIterable<string>;
  /** Writes one line to stdout. */
  write: (line: string) => void;
  version: string;
}

/**
 * Runs the model for an app on the other end of stdin and stdout, until stdin closes or
 * a quit command comes. Commands run one at a time, in order.
 */
export async function serveStdio(model: AppModel, options: StdioOptions): Promise<void> {
  const send = (event: Event) => options.write(JSON.stringify(event));
  let sentLogId = 0;
  let pending = false;
  const flush = () => {
    pending = false;
    const { log, ...state } = model.getState();
    for (const line of log) {
      if (line.id > sentLogId) {
        send({ type: "log", line });
        sentLogId = line.id;
      }
    }
    send({ type: "state", state });
  };
  // Many changes in one tick make one state line.
  const unsubscribe = model.subscribe(() => {
    if (pending) return;
    pending = true;
    queueMicrotask(flush);
  });

  send({ type: "hello", version: options.version, protocol: PROTOCOL_VERSION });
  flush();
  void model.open();

  // A sign-in waits for the phone, so it runs beside the queue rather than blocking it.
  let queue: Promise<void> = Promise.resolve();
  const reply = (id: Request["id"], error?: string) => {
    if (id === undefined) {
      if (error !== undefined) send({ type: "error", error });
    } else if (error === undefined) send({ type: "result", id, ok: true });
    else send({ type: "result", id, ok: false, error });
  };

  try {
    for await (const raw of options.input) {
      const text = raw.trim();
      if (text === "") continue;
      const parsed = parseRequest(text);
      if ("error" in parsed) {
        reply(parsed.id, parsed.error);
        continue;
      }
      const { id, command } = parsed;
      if (command.type === "quit") {
        await queue;
        reply(id);
        break;
      }
      const run = () =>
        perform(model, command).then(
          () => reply(id),
          (error: unknown) => reply(id, error instanceof Error ? error.message : String(error)),
        );
      if (command.type === "login") void run();
      else queue = queue.then(run);
    }
    await queue;
  } finally {
    await model.quit();
    if (pending) flush();
    unsubscribe();
    send({ type: "bye" });
  }
}

async function perform(model: AppModel, command: Command): Promise<void> {
  switch (command.type) {
    case "start":
      return model.start();
    case "stop":
      return model.stop();
    case "pause":
      return model.pause();
    case "resume":
      return model.resume();
    case "skip":
      return model.skip();
    case "login":
      return model.login();
    case "cancelLogin":
      return model.cancelLogin();
    case "logout":
      return model.logout();
    case "setMode":
      return model.setMode(command.mode);
    case "setSort":
      return model.setSort(command.sort);
    case "setMaxGames":
      return model.setMaxGames(command.maxGames);
    case "setList":
      return model.saveList(command.list, command.appIds);
    case "setSkipPrivateGames":
      return model.updateSettings(
        { skipPrivateGames: command.skip },
        command.skip ? "Private games are skipped." : "Private games are idled too.",
      );
    case "setVerbose":
      if (model.getState().verbose !== command.verbose) await model.toggleVerbose();
      return;
    case "quit":
      return;
  }
}

type Parsed = { id?: Request["id"]; command: Command } | { id?: Request["id"]; error: string };

/** Checks a line from stdin. Anything unexpected is an error message, never a throw. */
export function parseRequest(text: string): Parsed {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "Not JSON. Send one command object per line." };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { error: "A command is a JSON object with a type." };
  }
  const message = data as Record<string, unknown>;
  const rawId = message.id;
  const id = typeof rawId === "string" || typeof rawId === "number" ? rawId : undefined;
  const fail = (error: string): Parsed => (id === undefined ? { error } : { id, error });
  const ok = (command: Command): Parsed => (id === undefined ? { command } : { id, command });
  if (rawId !== undefined && id === undefined) return fail("id must be a string or a number.");

  switch (message.type) {
    case "start":
    case "stop":
    case "pause":
    case "resume":
    case "skip":
    case "login":
    case "cancelLogin":
    case "logout":
    case "quit":
      return ok({ type: message.type });
    case "setMode":
      return (IDLE_MODES as readonly unknown[]).includes(message.mode)
        ? ok({ type: "setMode", mode: message.mode as IdleMode })
        : fail(`mode must be one of: ${IDLE_MODES.join(", ")}.`);
    case "setSort":
      return (SORT_ORDERS as readonly unknown[]).includes(message.sort)
        ? ok({ type: "setSort", sort: message.sort as SortOrder })
        : fail(`sort must be one of: ${SORT_ORDERS.join(", ")}.`);
    case "setMaxGames": {
      const n = message.maxGames;
      return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_GAMES_LIMIT
        ? ok({ type: "setMaxGames", maxGames: n as number })
        : fail(`maxGames must be a whole number from 1 to ${MAX_GAMES_LIMIT}.`);
    }
    case "setList": {
      const { list, appIds } = message;
      if (list !== "blacklist" && list !== "whitelist") {
        return fail("list must be blacklist or whitelist.");
      }
      if (!Array.isArray(appIds) || !appIds.every(isAppId)) {
        return fail("appIds must be an array of app IDs.");
      }
      return ok({ type: "setList", list, appIds: [...new Set(appIds)] });
    }
    case "setSkipPrivateGames":
      return typeof message.skip === "boolean"
        ? ok({ type: "setSkipPrivateGames", skip: message.skip })
        : fail("skip must be true or false.");
    case "setVerbose":
      return typeof message.verbose === "boolean"
        ? ok({ type: "setVerbose", verbose: message.verbose })
        : fail("verbose must be true or false.");
    default:
      return fail(
        typeof message.type === "string"
          ? `Unknown command '${message.type}'.`
          : "A command needs a type.",
      );
  }
}
