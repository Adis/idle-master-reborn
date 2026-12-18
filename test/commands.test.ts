import { describe, expect, test } from "bun:test";
import { loginCommand } from "../src/commands/login.ts";
import { logoutCommand } from "../src/commands/logout.ts";
import { describeExpiry, whoamiCommand } from "../src/commands/whoami.ts";
import { loadSession, saveSession } from "../src/steam/session/store.ts";
import {
  FakeAuthSession,
  FakeSteamClient,
  fakeToken,
  STEAM_ID,
  testDeps,
} from "./helpers/fakes.ts";

const token = fakeToken(new Date("2027-07-01T00:00:00Z"));

async function signedIn(overrides = {}) {
  const deps = await testDeps(overrides);
  await saveSession(deps.paths.config, {
    accountName: "alice",
    steamId: STEAM_ID,
    refreshToken: token,
    savedAt: "2026-12-01T00:00:00.000Z",
  });
  return deps;
}

describe("login", () => {
  test("saves the session and names the device after the host", async () => {
    const names: string[] = [];
    const session = new FakeAuthSession(
      { actionRequired: false, qrChallengeUrl: "https://s.team/q/1" },
      token,
    );
    const deps = await testDeps({
      createAuthSession: (name) => {
        names.push(name);
        setTimeout(() => session.approve("alice"), 1);
        return session;
      },
    });
    expect(await loginCommand(deps, { password: false })).toBe(0);
    expect(names).toEqual(["Idle Master on testbox"]);
    expect(await loadSession(deps.paths.config)).toMatchObject({
      accountName: "alice",
      refreshToken: token,
    });
  });
});

describe("whoami", () => {
  test("reports account, expiry, connection and website", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    expect(await whoamiCommand(deps)).toBe(0);
    expect(deps.lines).toEqual([
      `Account:  alice (${STEAM_ID})`,
      "Session:  saved, expires 2027-07-01 (in 195 days)",
      "Steam:    connected as Alice",
      "Website:  badge page: signed in",
    ]);
    expect(client.loggedOff).toBe(true);
    expect(client.logOnCalls[0]?.machineName).toBe("Idle Master on testbox");
  });

  test("saves a renewed refresh token", async () => {
    const deps = await signedIn({ createSteamClient: () => new FakeSteamClient("ok", "renewed") });
    await whoamiCommand(deps);
    await Bun.sleep(5);
    expect((await loadSession(deps.paths.config))?.refreshToken).toBe("renewed");
  });

  test("a rejected session asks to sign in again", async () => {
    const deps = await signedIn({ createSteamClient: () => new FakeSteamClient(27) });
    expect(await whoamiCommand(deps)).toBe(1);
    expect(deps.lines.at(-1)).toContain("idle-master login");
  });

  test("a signed-out badge page fails", async () => {
    const deps = await signedIn({ fetch: async () => new Response("g_steamID = false;") });
    expect(await whoamiCommand(deps)).toBe(1);
    expect(deps.lines.at(-1)).toBe("Website:  badge page: NOT signed in");
  });
});

describe("logout", () => {
  test("deletes the session", async () => {
    const deps = await signedIn();
    expect(await logoutCommand(deps)).toBe(0);
    expect(await loadSession(deps.paths.config)).toBeNull();
    expect(deps.lines[1]).toContain("Idle Master on testbox");
  });

  test("is fine when not signed in", async () => {
    const deps = await testDeps();
    expect(await logoutCommand(deps)).toBe(0);
    expect(deps.lines).toEqual(["Not signed in. Nothing to do."]);
  });
});

test("describes expiry", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  expect(describeExpiry(null, now)).toBe("saved (expiry unknown)");
  expect(describeExpiry(new Date("2026-12-01T00:00:00Z"), now)).toBe("expired on 2026-12-01");
  expect(describeExpiry(new Date("2026-12-19T12:00:00Z"), now)).toBe(
    "saved, expires 2026-12-19 (in 1 day)",
  );
});
