import { expect, test } from "bun:test";
import {
  ConnectionError,
  connect,
  SessionRejectedError,
} from "../../src/steam/session/connection.ts";
import { FakeSteamClient, fakeToken, STEAM_ID } from "../helpers/fakes.ts";

const options = {
  refreshToken: fakeToken(new Date("2027-07-01T00:00:00Z")),
  machineName: "Idle Master on testbox",
};

test("returns the Steam ID, persona and cookies", async () => {
  const client = new FakeSteamClient();
  const connected = await connect(client, options);
  expect(connected).toEqual({
    steamId: STEAM_ID,
    personaName: "Alice",
    cookies: ["sessionid=sid", `steamLoginSecure=${STEAM_ID}%7C%7Cweb-token; Path=/`],
  });
  expect(client.logOnCalls).toEqual([options]);
});

test("hands a renewed refresh token to the caller", async () => {
  const renewed: string[] = [];
  await connect(new FakeSteamClient("ok", "new-token"), {
    ...options,
    onRefreshToken: (t) => renewed.push(t),
  });
  expect(renewed).toEqual(["new-token"]);
});

test.each([5, 15, 26, 27, 121])("EResult %d means the session was rejected", async (eresult) => {
  await expect(connect(new FakeSteamClient(eresult), options)).rejects.toBeInstanceOf(
    SessionRejectedError,
  );
});

test("other errors are connection errors", async () => {
  await expect(connect(new FakeSteamClient(2), options)).rejects.toBeInstanceOf(ConnectionError);
});

test("gives up after the timeout", async () => {
  await expect(
    connect(new FakeSteamClient("silent"), { ...options, timeoutMs: 10 }),
  ).rejects.toBeInstanceOf(ConnectionError);
});

test.each([
  ["a web-only token", fakeToken(new Date(), { aud: ["web"] })],
  ["a token from another issuer", fakeToken(new Date(), { iss: "other" })],
  ["something that is not a JWT", "garbage"],
])("%s is rejected without contacting Steam", async (_, refreshToken) => {
  const client = new FakeSteamClient();
  await expect(connect(client, { ...options, refreshToken })).rejects.toBeInstanceOf(
    SessionRejectedError,
  );
  expect(client.logOnCalls).toEqual([]);
});
