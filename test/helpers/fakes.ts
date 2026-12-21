import { EventEmitter } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Deps } from "../../src/commands/deps.ts";
import { abortError, systemClock } from "../../src/idle/clock.ts";
import type { SteamClient } from "../../src/steam/session/connection.ts";
import type { AuthSession, LoginPrompter, StartResponse } from "../../src/steam/session/login.ts";

export const STEAM_ID = "76561198000000001";

/** A JWT-shaped token with the given expiry. The signature is fake. */
export function fakeToken(exp: Date, claims: object = {}): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = {
    iss: "steam",
    aud: ["client", "web"],
    sub: STEAM_ID,
    exp: Math.floor(exp.getTime() / 1000),
    ...claims,
  };
  return `${part({ alg: "EdDSA", typ: "JWT" })}.${part(payload)}.c2ln`;
}

export class FakeAuthSession extends EventEmitter implements AuthSession {
  loginTimeout = 0;
  accountName = "";
  refreshToken = "";
  steamID = { getSteamID64: () => STEAM_ID };
  submittedCodes: string[] = [];
  credentials: { accountName: string; password: string } | null = null;
  /** Codes that submitSteamGuardCode accepts. */
  goodCodes = new Set<string>();

  constructor(
    private readonly startResponse: StartResponse,
    private readonly token = "refresh-token",
  ) {
    super();
  }

  async startWithQR(): Promise<StartResponse> {
    return this.startResponse;
  }

  async startWithCredentials(details: { accountName: string; password: string }) {
    this.credentials = details;
    return this.startResponse;
  }

  async submitSteamGuardCode(code: string): Promise<void> {
    this.submittedCodes.push(code);
    if (!this.goodCodes.has(code)) throw new Error("InvalidCode");
    queueMicrotask(() => this.approve("alice"));
  }

  cancelLoginAttempt(): boolean {
    return true;
  }

  /** Simulates Steam approving the sign-in. */
  approve(accountName: string): void {
    this.accountName = accountName;
    this.refreshToken = this.token;
    this.emit("authenticated");
  }
}

export class FakePrompter implements LoginPrompter {
  infos: string[] = [];
  qrUrls: string[] = [];
  scans = 0;
  questions: { question: string; hidden: boolean }[] = [];

  /** Answers handed out in order. A function answer can wait or react to the abort signal. */
  constructor(
    private readonly answers: (string | ((signal?: AbortSignal) => Promise<string>))[] = [],
  ) {}

  info(message: string): void {
    this.infos.push(message);
  }

  showQr(url: string): void {
    this.qrUrls.push(url);
  }

  scanned(): void {
    this.scans++;
  }

  async ask(question: string, options: { hidden?: boolean; signal?: AbortSignal } = {}) {
    this.questions.push({ question, hidden: options.hidden === true });
    const next = this.answers.shift();
    if (next === undefined) throw new Error(`No answer queued for: ${question}`);
    return typeof next === "function" ? next(options.signal) : next;
  }
}

/** Never resolves; rejects when the signal aborts, like readline does. */
export function waitForAbort(signal?: AbortSignal): Promise<string> {
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
}

export class FakeSteamClient extends EventEmitter implements SteamClient {
  steamID: { getSteamID64(): string } | null = null;
  logOnCalls: { refreshToken: string; machineName?: string }[] = [];
  loggedOff = false;
  /** Every list sent with gamesPlayed, in order. */
  played: number[][] = [];
  webLogOnCalls = 0;
  /** Cookies sent after webLogOn, or null to never answer. */
  webLogOnCookies: string[] | null = ["sessionid=sid2", "steamLoginSecure=renewed; Path=/"];

  /** What happens on logOn: "ok", an EResult error code, or "silent". */
  constructor(
    private readonly behavior: "ok" | "silent" | number = "ok",
    private readonly renewedToken?: string,
  ) {
    super();
  }

  logOn(details: { refreshToken: string; machineName?: string }): void {
    this.logOnCalls.push(details);
    queueMicrotask(() => {
      if (this.behavior === "silent") return;
      if (typeof this.behavior === "number") {
        this.emit(
          "error",
          Object.assign(new Error(`EResult ${this.behavior}`), { eresult: this.behavior }),
        );
        return;
      }
      this.steamID = { getSteamID64: () => STEAM_ID };
      this.emit("loggedOn", {});
      this.emit("accountInfo", "Alice");
      if (this.renewedToken) this.emit("refreshToken", this.renewedToken);
      this.emit("webSession", "sid", [
        "sessionid=sid",
        `steamLoginSecure=${STEAM_ID}%7C%7Cweb-token; Path=/`,
      ]);
    });
  }

  logOff(): void {
    this.loggedOff = true;
  }

  gamesPlayed(appIds: number[]): void {
    this.played.push([...appIds]);
  }

  webLogOn(): void {
    this.webLogOnCalls++;
    const cookies = this.webLogOnCookies;
    if (cookies) queueMicrotask(() => this.emit("webSession", "sid2", cookies));
  }
}

export function signedInBadgePage(steamId = STEAM_ID): string {
  return `<html><script>g_steamID = "${steamId}";</script><div class="badge_row is_link"></div></html>`;
}

export async function testDeps(overrides: Partial<Deps> = {}): Promise<Deps & { lines: string[] }> {
  const root = await mkdtemp(join(tmpdir(), "idle-master-test-"));
  const lines: string[] = [];
  return {
    paths: { config: join(root, "config"), state: join(root, "state") },
    hostname: "testbox",
    now: () => new Date("2026-12-18T00:00:00Z"),
    out: (line) => lines.push(line),
    logFile: () => {},
    prompter: new FakePrompter(),
    createAuthSession: () => new FakeAuthSession({ actionRequired: false }),
    createSteamClient: () => new FakeSteamClient(),
    fetch: async () => new Response(signedInBadgePage()),
    clock: systemClock,
    random: () => 0.5,
    onInterrupt: () => () => {},
    interactive: false,
    ...overrides,
    lines,
  };
}

/** A clock whose sleeps finish at once and move virtual time forward. */
export class FakeClock {
  time = 0;
  sleeps: number[] = [];
  /** Called after each sleep, to script what happens meanwhile. */
  onSleep?: (clock: FakeClock) => void;

  /** With yieldToTimers, each sleep also waits for real timers, so other work can run. */
  constructor(private readonly yieldToTimers = false) {}

  now(): number {
    return this.time;
  }

  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw abortError();
    if (this.yieldToTimers) await new Promise((resolve) => setTimeout(resolve, 1));
    else await Promise.resolve();
    this.time += ms;
    this.sleeps.push(ms);
    this.onSleep?.(this);
    if (signal?.aborted) throw abortError();
  }
}

/** Answers Steam's private app list call: `{"response":{"private_apps":{"appids":[...]}}}`. */
export function privateAppsResponse(appids: number[] = []): Response {
  return Response.json({ response: appids.length > 0 ? { private_apps: { appids } } : {} });
}

export const isPrivateAppsUrl = (url: string) => url.includes("GetPrivateAppList");
