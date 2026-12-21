import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Deps } from "../../src/commands/deps.ts";
import { loadSettings } from "../../src/config/settings.ts";
import type { Event } from "../../src/serve/protocol.ts";
import { parseRequest, serveStdio } from "../../src/serve/stdio.ts";
import { saveSession } from "../../src/steam/session/store.ts";
import { AppModel } from "../../src/ui/app-model.ts";
import {
  FakeAuthSession,
  FakeClock,
  FakeSteamClient,
  fakeToken,
  isPrivateAppsUrl,
  privateAppsResponse,
  STEAM_ID,
  testDeps,
} from "../helpers/fakes.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dir, "..", "fixtures", name), "utf8");
const badges = fixture("synthetic-badges-p1.html").replace(
  /<a class="page(link|btn)"[^>]*>[^<]*<\/a>/g,
  "",
);
const gamecards = fixture("synthetic-gamecards.html");
const QR_URL = "https://s.team/q/1/2";

async function signedIn(overrides: Partial<Deps> = {}) {
  const deps = await testDeps({
    fetch: async (url: string) =>
      isPrivateAppsUrl(url)
        ? privateAppsResponse()
        : new Response(url.includes("/gamecards/") ? gamecards : badges),
    clock: new FakeClock(true),
    ...overrides,
  });
  await saveSession(deps.paths.config, {
    accountName: "alice",
    steamId: STEAM_ID,
    refreshToken: fakeToken(new Date("2027-07-01T00:00:00Z")),
    savedAt: "2026-12-01T00:00:00.000Z",
  });
  return deps;
}

/** Stands in for stdin: lines are sent one by one, and close() ends it. */
class Stdin implements AsyncIterable<string> {
  #lines: string[] = [];
  #closed = false;
  #wake: (() => void) | null = null;

  send(command: unknown): void {
    this.line(JSON.stringify(command));
  }

  line(text: string): void {
    this.#lines.push(text);
    this.#wake?.();
  }

  close(): void {
    this.#closed = true;
    this.#wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<string> {
    while (true) {
      const line = this.#lines.shift();
      if (line !== undefined) yield line;
      else if (this.#closed) return;
      else await new Promise<void>((resolve) => (this.#wake = resolve));
    }
  }
}

async function serve(deps: Deps) {
  const stdin = new Stdin();
  const out: string[] = [];
  const model = await AppModel.create(deps, { lockName: "the desktop app" });
  const done = serveStdio(model, {
    input: stdin,
    write: (line) => out.push(line),
    version: "9.9.9",
  });
  const events = () => out.map((line) => JSON.parse(line) as Event);
  const lastState = () => events().findLast((e) => e.type === "state");
  const phase = () => {
    const state = lastState();
    return state?.type === "state" ? state.state.phase : undefined;
  };
  const logText = () =>
    events().flatMap((e) => (e.type === "log" ? [e.line.text.replace(/^\[[\d:]+\] /, "")] : []));
  return { stdin, out, events, lastState, phase, logText, done };
}

const until = async (check: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe("serve --stdio", () => {
  test("says hello, sends the state, and says bye when stdin closes", async () => {
    const s = await serve(await testDeps());
    await until(() => s.phase() === "signed-out");
    s.stdin.close();
    await s.done;
    const events = s.events();
    expect(events[0]).toEqual({ type: "hello", version: "9.9.9", protocol: 1 });
    expect(events.at(-1)).toEqual({ type: "bye" });
    expect(s.out.every((line) => !line.includes("\n"))).toBe(true);
    const state = s.lastState();
    expect(state?.type === "state" && "log" in state.state).toBe(false);
    expect(s.logText()).toContain(
      "Not signed in. Type /login to sign in with the Steam mobile app.",
    );
  });

  test("idles on start, pauses, and stops Steam when stdin closes", async () => {
    const client = new FakeSteamClient();
    const s = await serve(await signedIn({ createSteamClient: () => client }));
    s.stdin.send({ id: 1, type: "start" });
    await until(() => s.phase() === "idling");
    expect(s.events()).toContainEqual({ type: "result", id: 1, ok: true });
    expect(client.played.at(-1)).toEqual([570]);

    s.stdin.send({ id: "p", type: "pause" });
    await until(() => s.phase() === "paused");
    expect(client.played.at(-1)).toEqual([]);

    s.stdin.close();
    await s.done;
    expect(client.loggedOff).toBe(true);
    expect(s.events().at(-1)).toEqual({ type: "bye" });
  });

  test("holds the idle lock as the desktop app while idling", async () => {
    const deps = await signedIn();
    const lockFile = join(deps.paths.state, "idle.lock");
    const s = await serve(deps);
    s.stdin.send({ type: "start" });
    await until(() => s.phase() === "idling");
    expect(JSON.parse(readFileSync(lockFile, "utf8")).by).toBe("the desktop app");
    s.stdin.close();
    await s.done;
    expect(existsSync(lockFile)).toBe(false);
  });

  test("a quit command stops like closing stdin", async () => {
    const client = new FakeSteamClient();
    const s = await serve(await signedIn({ createSteamClient: () => client }));
    s.stdin.send({ type: "start" });
    await until(() => s.phase() === "idling");
    s.stdin.send({ id: 9, type: "quit" });
    await s.done;
    expect(client.loggedOff).toBe(true);
    expect(s.events().slice(-1)).toEqual([{ type: "bye" }]);
    expect(s.events()).toContainEqual({ type: "result", id: 9, ok: true });
  });

  test("settings commands are saved and show in the state", async () => {
    const deps = await signedIn();
    const s = await serve(deps);
    s.stdin.send({ id: 1, type: "setMode", mode: "solo" });
    s.stdin.send({ id: 2, type: "setMaxGames", maxGames: 5 });
    s.stdin.send({ id: 3, type: "setList", list: "blacklist", appIds: [570, 570, 730] });
    s.stdin.send({ id: 4, type: "setSkipPrivateGames", skip: false });
    await until(() => s.events().some((e) => e.type === "result" && e.id === 4));
    const settings = await loadSettings(deps.paths.config);
    expect(settings).toMatchObject({
      mode: "solo",
      maxGames: 5,
      blacklist: [570, 730],
      skipPrivateGames: false,
    });
    const state = s.lastState();
    expect(state?.type === "state" && state.state.settings).toEqual(settings);
    s.stdin.close();
    await s.done;
  });

  test("bad lines get an error and the next command still runs", async () => {
    const s = await serve(await signedIn());
    s.stdin.line("not json");
    s.stdin.send({ id: 1, type: "fly" });
    s.stdin.send({ id: 2, type: "setMaxGames", maxGames: 99 });
    s.stdin.send({ id: 3, type: "setSort", sort: "most-drops" });
    await until(() => s.events().some((e) => e.type === "result" && e.id === 3));
    expect(s.events()).toContainEqual({
      type: "error",
      error: "Not JSON. Send one command object per line.",
    });
    expect(s.events()).toContainEqual({
      type: "result",
      id: 1,
      ok: false,
      error: "Unknown command 'fly'.",
    });
    expect(s.events()).toContainEqual({
      type: "result",
      id: 2,
      ok: false,
      error: "maxGames must be a whole number from 1 to 32.",
    });
    expect(s.events()).toContainEqual({ type: "result", id: 3, ok: true });
    s.stdin.close();
    await s.done;
  });

  test("a QR sign-in shows its code in the state, and can be cancelled", async () => {
    const session = new FakeAuthSession({ actionRequired: false, qrChallengeUrl: QR_URL });
    const s = await serve(await testDeps({ createAuthSession: () => session }));
    await until(() => s.phase() === "signed-out");
    s.stdin.send({ type: "login" });
    await until(() => {
      const state = s.lastState();
      return state?.type === "state" && state.state.signIn?.qrUrl === QR_URL;
    });
    // Commands keep working while the sign-in waits for the phone.
    s.stdin.send({ id: "v", type: "setVerbose", verbose: true });
    await until(() => s.events().some((e) => e.type === "result" && e.id === "v"));

    s.stdin.send({ id: "c", type: "cancelLogin" });
    await until(() => s.events().some((e) => e.type === "result" && e.id === "c"));
    const state = s.lastState();
    expect(state?.type === "state" && state.state.signIn).toBeNull();
    expect(s.phase()).toBe("signed-out");
    expect(s.logText()).toContain("Sign-in cancelled.");
    s.stdin.close();
    await s.done;
  });

  test("a QR sign-in that is approved ends ready to idle", async () => {
    const session = new FakeAuthSession({ actionRequired: false, qrChallengeUrl: QR_URL });
    const s = await serve(await testDeps({ createAuthSession: () => session }));
    s.stdin.send({ type: "login" });
    await until(() => {
      const state = s.lastState();
      return state?.type === "state" && state.state.signIn !== null;
    });
    session.approve("alice");
    await until(() => s.phase() === "ready");
    s.stdin.close();
    await s.done;
  });
});

describe("parseRequest", () => {
  test("keeps the id and checks each field", () => {
    expect(parseRequest('{"id":"a","type":"start"}')).toEqual({
      id: "a",
      command: { type: "start" },
    });
    expect(parseRequest('{"type":"setMode","mode":"fast"}')).toEqual({
      command: { type: "setMode", mode: "fast" },
    });
    expect(parseRequest('{"type":"setMode","mode":"slow"}')).toEqual({
      error: "mode must be one of: default, solo, one-then-many, fast, whitelist.",
    });
    expect(parseRequest('{"type":"setList","list":"whitelist","appIds":[0]}')).toEqual({
      error: "appIds must be an array of app IDs.",
    });
    expect(parseRequest('{"type":"setList","list":"other","appIds":[]}')).toEqual({
      error: "list must be blacklist or whitelist.",
    });
    expect(parseRequest("[1]")).toEqual({ error: "A command is a JSON object with a type." });
    expect(parseRequest('{"id":{},"type":"start"}')).toEqual({
      error: "id must be a string or a number.",
    });
    expect(parseRequest("{}")).toEqual({ error: "A command needs a type." });
  });
});
