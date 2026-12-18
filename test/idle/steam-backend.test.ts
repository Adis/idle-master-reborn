import { describe, expect, test } from "bun:test";
import { RECONNECT_DELAY_MS, SteamIdleBackend } from "../../src/idle/steam-backend.ts";
import { type Connected, SessionRejectedError } from "../../src/steam/session/connection.ts";
import { FakeClock, FakeSteamClient, STEAM_ID } from "../helpers/fakes.ts";

const connected: Connected = { steamId: STEAM_ID, personaName: "Alice", cookies: ["a=b"] };
const loggedInElsewhere = () => Object.assign(new Error("LoggedInElsewhere"), { eresult: 6 });

function setup(reconnect: () => Promise<Connected> = async () => connected) {
  const client = new FakeSteamClient();
  const clock = new FakeClock();
  const reconnected: Connected[] = [];
  const failures: unknown[] = [];
  const backend = new SteamIdleBackend(client, {
    clock,
    reconnect,
    onReconnected: (c) => reconnected.push(c),
    onReconnectFailed: (e) => failures.push(e),
    isFatal: (e) => e instanceof SessionRejectedError,
  });
  return { client, clock, backend, reconnected, failures };
}

describe("steam idle backend", () => {
  test("sends the games through gamesPlayed", () => {
    const { client, backend } = setup();
    backend.setGames([570, 440]);
    backend.setGames([]);
    expect(client.played).toEqual([[570, 440], []]);
  });

  test("is blocked while the account plays elsewhere and waits for Steam to free it", async () => {
    const { client, backend } = setup();
    client.emit("playingState", true, 730);
    expect(backend.isBlocked()).toBe(true);
    let free = false;
    const waiting = backend.waitUntilFree(new AbortController().signal).then(() => {
      free = true;
    });
    await Promise.resolve();
    expect(free).toBe(false);
    client.emit("playingState", false, 0);
    await waiting;
    expect(backend.isBlocked()).toBe(false);
  });

  test("reconnects after Steam ends the connection, and stays quiet until then", async () => {
    const { client, clock, backend, reconnected } = setup();
    client.emit("error", loggedInElsewhere());
    expect(backend.isBlocked()).toBe(true);
    backend.setGames([570]);
    expect(client.played).toEqual([]);
    await backend.waitUntilFree(new AbortController().signal);
    expect(clock.sleeps).toEqual([RECONNECT_DELAY_MS]);
    expect(reconnected).toEqual([connected]);
    expect(backend.isBlocked()).toBe(false);
  });

  test("keeps trying when a reconnect fails", async () => {
    let attempts = 0;
    const { client, clock, backend, failures } = setup(async () => {
      attempts++;
      if (attempts < 3) throw new Error("no network");
      return connected;
    });
    client.emit("disconnected", 3, "NoConnection");
    await backend.waitUntilFree(new AbortController().signal);
    expect(attempts).toBe(3);
    expect(failures).toHaveLength(2);
    expect(clock.time).toBe(3 * RECONNECT_DELAY_MS);
  });

  test("gives up when Steam rejects the session", async () => {
    const { client, backend } = setup(async () => {
      throw new SessionRejectedError();
    });
    client.emit("error", loggedInElsewhere());
    await expect(backend.waitUntilFree(new AbortController().signal)).rejects.toThrow(
      SessionRejectedError,
    );
  });

  test("stops waiting on Ctrl+C", async () => {
    const { client, backend } = setup();
    client.emit("playingState", true, 730);
    const controller = new AbortController();
    const waiting = backend.waitUntilFree(controller.signal);
    controller.abort();
    await expect(waiting).rejects.toThrow("Stopped");
  });
});
