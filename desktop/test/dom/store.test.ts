import { describe, expect, test } from "bun:test";
import { CoreStore } from "../../src/core/store.ts";
import { FakeTransport, logLine, state } from "./fakes.ts";

describe("core store", () => {
  test("numbers commands and keeps state, log and errors", () => {
    const transport = new FakeTransport();
    const store = new CoreStore(transport);
    store.send({ type: "start" });
    store.send({ type: "pause" });
    expect(transport.sent).toEqual([
      { type: "start", id: 1 },
      { type: "pause", id: 2 },
    ]);
    transport.emit({ type: "hello", version: "1.0.1", protocol: 1 });
    transport.emit({ type: "state", state: state({ phase: "idling" }) });
    transport.emit({ type: "log", line: logLine("a") });
    transport.emit({ type: "result", id: 2, ok: false, error: "Not idling." });
    const view = store.getView();
    expect(view.connected).toBe(true);
    expect(view.version).toBe("1.0.1");
    expect(view.state?.phase).toBe("idling");
    expect(view.log).toHaveLength(1);
    expect(view.lastError).toBe("Not idling.");
  });

  test("a new hello starts the log over", () => {
    const transport = new FakeTransport();
    const store = new CoreStore(transport);
    transport.emit({ type: "log", line: logLine("old") });
    transport.emit({ type: "hello", version: "1.0.1", protocol: 1 });
    expect(store.getView().log).toEqual([]);
  });
});
