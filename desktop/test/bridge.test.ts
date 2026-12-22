import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { type Bridge, createBridge } from "../scripts/bridge.ts";

const ORIGIN = "http://localhost:5173";

// The DOM from test/setup.ts replaces fetch, WebSocket and Response; the bridge is a
// real server, so these tests run without it.
beforeAll(() => GlobalRegistrator.unregister());
afterAll(() => GlobalRegistrator.register({ url: "http://localhost:5173/" }));
let bridge: Bridge | null = null;

afterEach(async () => {
  await bridge?.close();
  bridge = null;
});

function start(): Bridge {
  bridge = createBridge({
    command: ["bun", join(import.meta.dir, "fixtures", "fake-core.ts")],
    allowedOrigins: [ORIGIN],
  });
  return bridge;
}

/** Opens a socket and collects what it receives. Bun's WebSocket takes headers. */
function connect(url: string, origin = ORIGIN) {
  const received: { type: string; id?: number }[] = [];
  const socket = new WebSocket(url, { headers: { Origin: origin } } as unknown as string[]);
  socket.addEventListener("message", (m) => received.push(JSON.parse(String(m.data))));
  const opened = new Promise<boolean>((resolve) => {
    socket.addEventListener("open", () => resolve(true));
    socket.addEventListener("error", () => resolve(false));
  });
  return { socket, received, opened };
}

const until = async (check: () => boolean) => {
  const end = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(10);
  }
};

describe("dev bridge", () => {
  test("listens on loopback and refuses a wrong token or another page", async () => {
    const { url, port } = start();
    expect(url).toStartWith(`ws://127.0.0.1:${port}/?token=`);
    const noToken = await fetch(`http://127.0.0.1:${port}/`, { headers: { Origin: ORIGIN } });
    expect(noToken.status).toBe(403);
    const token = new URL(url).searchParams.get("token");
    const otherPage = await fetch(`http://127.0.0.1:${port}/?token=${token}`, {
      headers: { Origin: "http://evil.example" },
    });
    expect(otherPage.status).toBe(403);
    expect(await connect(url, "http://evil.example").opened).toBe(false);
  });

  test("relays commands and events, and replays hello and state to a late page", async () => {
    const { url } = start();
    const first = connect(url);
    expect(await first.opened).toBe(true);
    await until(() => first.received.length >= 2);
    expect(first.received.map((e) => e.type)).toEqual(["hello", "state"]);

    first.socket.send(JSON.stringify({ id: 7, type: "start" }));
    await until(() => first.received.some((e) => e.type === "result"));
    expect(first.received.at(-1)).toEqual({ type: "result", id: 7, ok: true } as never);

    const late = connect(url);
    await until(() => late.received.length >= 2);
    expect(late.received.map((e) => e.type)).toEqual(["hello", "state"]);
    first.socket.close();
    late.socket.close();
  });
});
