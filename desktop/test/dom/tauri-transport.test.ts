import { describe, expect, test } from "bun:test";
import type { Event } from "../../../src/serve/protocol.ts";
import { type CoreLine, type TauriApi, TauriTransport } from "../../src/core/tauri-transport.ts";

/** Stands in for the shell: records invokes, and lets a test fire events. */
function fakeShell(attach: { running: boolean; lines: CoreLine[] }) {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  const invoked: [string, unknown][] = [];
  let release: () => void = () => {};
  const attached = new Promise<void>((resolve) => {
    release = resolve;
  });
  const api: TauriApi = {
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      invoked.push([command, args]);
      if (command === "core_attach") {
        await attached;
        return attach as T;
      }
      return undefined as T;
    },
    async listen<T>(event: string, handler: (event: { payload: T }) => void) {
      handlers.set(event, handler as (event: { payload: unknown }) => void);
      return () => handlers.delete(event);
    },
  };
  const fire = (event: string, payload: unknown) => handlers.get(event)?.({ payload });
  return { api, invoked, fire, release, handlers };
}

const line = (seq: number, event: Event): CoreLine => ({ seq, text: JSON.stringify(event) });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("tauri transport", () => {
  test("catches up from the replay, and counts each line once", async () => {
    const hello = line(1, { type: "hello", version: "1.0.1", protocol: 1 });
    const bye = line(2, { type: "bye" });
    const shell = fakeShell({ running: true, lines: [hello, bye] });
    const transport = new TauriTransport(shell.api);
    const events: Event[] = [];
    const status: boolean[] = [];
    transport.listen((e) => events.push(e));
    transport.onStatus((s) => status.push(s));
    await settle();
    // A live line that is also in the replay arrives first.
    shell.fire("core://line", hello);
    shell.release();
    await settle();
    shell.fire("core://line", bye);
    shell.fire("core://line", line(3, { type: "error", error: "x" }));
    expect(events.map((e) => e.type)).toEqual(["hello", "bye", "error"]);
    expect(status[0]).toBe(true);
  });

  test("sends commands as one line, and reports a failed send as an error", async () => {
    const shell = fakeShell({ running: true, lines: [] });
    shell.api.invoke = (async (command: string, args?: Record<string, unknown>) => {
      shell.invoked.push([command, args]);
      if (command === "core_send") throw "The idler is not running.";
      return { running: true, lines: [] };
    }) as TauriApi["invoke"];
    const transport = new TauriTransport(shell.api);
    const events: Event[] = [];
    transport.listen((e) => events.push(e));
    transport.send({ type: "pause", id: 4 });
    await settle();
    expect(shell.invoked).toContainEqual(["core_send", { line: '{"type":"pause","id":4}' }]);
    expect(events).toEqual([{ type: "error", error: "The idler is not running." }]);
  });

  test("the core stopping shows as disconnected, and close stops listening", async () => {
    const shell = fakeShell({ running: true, lines: [] });
    shell.release();
    const transport = new TauriTransport(shell.api);
    const status: boolean[] = [];
    transport.onStatus((s) => status.push(s));
    await settle();
    shell.fire("core://status", false);
    expect(status).toEqual([true, false]);
    transport.close();
    await settle();
    expect(shell.handlers.size).toBe(0);
  });
});
