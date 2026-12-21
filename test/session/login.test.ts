import { describe, expect, test } from "bun:test";
import { EAuthSessionGuardType } from "steam-session";
import { LoginError, loginWithPassword, loginWithQr } from "../../src/steam/session/login.ts";
import { FakeAuthSession, FakePrompter, STEAM_ID, waitForAbort } from "../helpers/fakes.ts";

describe("QR sign-in", () => {
  test("shows the QR code and returns the session once approved", async () => {
    const session = new FakeAuthSession({
      actionRequired: false,
      qrChallengeUrl: "https://s.team/q/1/2",
    });
    const prompter = new FakePrompter();
    const result = loginWithQr(prompter, session);
    await Bun.sleep(0);
    expect(prompter.qrUrls).toEqual(["https://s.team/q/1/2"]);
    session.emit("remoteInteraction");
    expect(prompter.scans).toBe(1);
    session.approve("alice");
    expect(await result).toEqual({
      accountName: "alice",
      steamId: STEAM_ID,
      refreshToken: "refresh-token",
    });
    expect(prompter.infos.some((m) => m.includes("Approve"))).toBe(true);
  });

  test("a timeout becomes a LoginError", async () => {
    const session = new FakeAuthSession({
      actionRequired: false,
      qrChallengeUrl: "https://s.team/q/1/2",
    });
    const result = loginWithQr(new FakePrompter(), session);
    await Bun.sleep(0);
    session.emit("timeout");
    await expect(result).rejects.toBeInstanceOf(LoginError);
  });
});

describe("password sign-in", () => {
  test("no Steam Guard needed", async () => {
    const session = new FakeAuthSession({ actionRequired: false });
    const prompter = new FakePrompter(["alice", "hunter2"]);
    const result = loginWithPassword(prompter, session);
    await Bun.sleep(0);
    session.approve("alice");
    expect((await result).accountName).toBe("alice");
    expect(session.credentials).toEqual({ accountName: "alice", password: "hunter2" });
    expect(prompter.questions[1]).toEqual({ question: "Password: ", hidden: true });
  });

  test("retries a wrong Steam Guard code", async () => {
    const session = new FakeAuthSession({
      actionRequired: true,
      validActions: [{ type: EAuthSessionGuardType.DeviceCode }],
    });
    session.goodCodes.add("GOOD1");
    const prompter = new FakePrompter(["alice", "pw", "BAD99", "GOOD1"]);
    const result = await loginWithPassword(prompter, session);
    expect(result.accountName).toBe("alice");
    expect(session.submittedCodes).toEqual(["BAD99", "GOOD1"]);
    expect(prompter.infos).toContain("Steam did not accept that code. Try again.");
  });

  test("approving in the app ends a pending code prompt", async () => {
    const session = new FakeAuthSession({
      actionRequired: true,
      validActions: [
        { type: EAuthSessionGuardType.DeviceConfirmation },
        { type: EAuthSessionGuardType.DeviceCode },
      ],
    });
    const prompter = new FakePrompter(["alice", "pw", waitForAbort]);
    const result = loginWithPassword(prompter, session);
    await Bun.sleep(5);
    expect(prompter.questions[2]?.question).toContain("or approve in the app");
    session.approve("alice");
    expect((await result).accountName).toBe("alice");
    expect(session.submittedCodes).toEqual([]);
  });

  test("email confirmation tells the user to open the link", async () => {
    const session = new FakeAuthSession({
      actionRequired: true,
      validActions: [{ type: EAuthSessionGuardType.EmailConfirmation }],
    });
    const prompter = new FakePrompter(["alice", "pw"]);
    const result = loginWithPassword(prompter, session);
    await Bun.sleep(0);
    session.approve("alice");
    await result;
    expect(prompter.infos.some((m) => m.includes("email"))).toBe(true);
  });

  test("empty credentials are refused before contacting Steam", async () => {
    const session = new FakeAuthSession({ actionRequired: false });
    await expect(loginWithPassword(new FakePrompter(["", ""]), session)).rejects.toBeInstanceOf(
      LoginError,
    );
    expect(session.credentials).toBeNull();
  });
});
