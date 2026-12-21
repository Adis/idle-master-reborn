import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { cleanup, render } from "ink-testing-library";
import type { Deps } from "../../src/commands/deps.ts";
import { loadSettings } from "../../src/config/settings.ts";
import { saveKnownGames } from "../../src/idle/known-games.ts";
import { saveSession } from "../../src/steam/session/store.ts";
import { App } from "../../src/ui/App.tsx";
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
import { resize } from "../helpers/terminal.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dir, "..", "fixtures", name), "utf8");
const badges = fixture("synthetic-badges-p1.html").replace(
  /<a class="page(link|btn)"[^>]*>[^<]*<\/a>/g,
  "",
);
const gamecards = fixture("synthetic-gamecards.html");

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

let debugFrame: (() => string) | undefined;
const until = async (check: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out${debugFrame ? `:\n${debugFrame()}` : ""}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};

const plain = (text: string) => stripVTControlCharacters(text);
const QR_URL = "https://s.team/q/1/2";

/** interface.json as saved, or "" before it is written. */
const savedUi = (deps: Deps) => {
  try {
    return readFileSync(join(deps.paths.state, "interface.json"), "utf8");
  } catch {
    return "";
  }
};

afterEach(() => cleanup());

describe("app model", () => {
  test("starts idling, then pause, resume and quit tell Steam", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const model = await AppModel.create(deps);
    await model.start();
    await until(() => model.getState().phase === "idling");
    expect(model.getState().idling?.games[0]?.name).toBe("Dota 2");
    expect(model.getState().dropsLeft).toBe(4);

    model.pause();
    await until(() => model.getState().phase === "paused");
    expect(client.played.at(-1)).toEqual([]);
    model.resume();
    await until(() => model.getState().phase === "idling");
    expect(client.played.at(-1)).toEqual([570]);

    await model.quit();
    expect(client.played.at(-1)).toEqual([]);
    expect(client.loggedOff).toBe(true);
  });

  test("holds the idle lock while idling and lets go at quit", async () => {
    const deps = await signedIn();
    const lockFile = join(deps.paths.state, "idle.lock");
    const model = await AppModel.create(deps);
    await model.start();
    await until(() => model.getState().phase === "idling");
    expect(JSON.parse(readFileSync(lockFile, "utf8")).by).toBe("the terminal interface");
    await model.quit();
    expect(existsSync(lockFile)).toBe(false);
  });

  test("won't idle while another Idle Master does, and says so", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const holder = { pid: process.ppid, by: "the desktop app", startedAt: "2026-12-21T09:00:00Z" };
    await mkdir(deps.paths.state, { recursive: true });
    await writeFile(join(deps.paths.state, "idle.lock"), JSON.stringify(holder));
    const model = await AppModel.create(deps, { lockName: "the terminal interface" });
    await model.start();
    expect(model.getState().phase).toBe("ready");
    const texts = model.getState().log.map((l) => l.text);
    expect(
      texts.some((t) => t.includes("Already idling in another Idle Master (the desktop app")),
    ).toBe(true);
    expect(texts.at(-1)).toMatch(/Type \/start to try again/);
    expect(client.played).toEqual([]);
    await model.quit();
    expect(JSON.parse(readFileSync(join(deps.paths.state, "idle.lock"), "utf8"))).toEqual(holder);
  });

  test("a QR sign-in is in the state until it ends", async () => {
    const session = new FakeAuthSession({ actionRequired: false, qrChallengeUrl: QR_URL });
    const model = await AppModel.create(await testDeps({ createAuthSession: () => session }));
    expect(model.getState().signIn).toBeNull();
    const done = model.login();
    await until(() => model.getState().signIn !== null);
    expect(model.getState().signIn).toEqual({ qrUrl: QR_URL, scanned: false });
    expect(model.getState().phase).toBe("signing-in");

    session.emit("remoteInteraction");
    expect(model.getState().signIn).toEqual({ qrUrl: QR_URL, scanned: true });

    session.approve("alice");
    await done;
    expect(model.getState().signIn).toBeNull();
    expect(model.getState().phase).toBe("ready");
  });

  test("a failed QR sign-in clears it too", async () => {
    const session = new FakeAuthSession({ actionRequired: false, qrChallengeUrl: QR_URL });
    const model = await AppModel.create(await testDeps({ createAuthSession: () => session }));
    const done = model.login();
    await until(() => model.getState().signIn !== null);
    session.emit("timeout");
    await done;
    expect(model.getState().signIn).toBeNull();
    expect(model.getState().phase).toBe("signed-out");
  });

  test("without a session it asks for /login", async () => {
    const model = await AppModel.create(await testDeps());
    await model.start();
    expect(model.getState().phase).toBe("signed-out");
    expect(model.getState().log.at(-1)?.text).toMatch(/Type \/login/);
  });

  test("a rejected session signs out and says how to sign in again", async () => {
    const deps = await signedIn({ createSteamClient: () => new FakeSteamClient(27) });
    const model = await AppModel.create(deps);
    await model.start();
    expect(model.getState().phase).toBe("signed-out");
  });

  test("mode changes are saved and applied to the running engine", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const model = await AppModel.create(deps);
    await model.start();
    await until(() => model.getState().phase === "idling");
    await model.setMode("solo");
    expect((await loadSettings(deps.paths.config)).mode).toBe("solo");
    await until(() => model.getState().log.some((l) => l.text.includes("Settings changed")));
    await model.quit();
  });
});

describe("opening the interface", () => {
  test("quitting while the badge pages load stops at once and tells Steam", async () => {
    const client = new FakeSteamClient();
    let pageLoads = 0;
    const deps = await signedIn({
      createSteamClient: () => client,
      // Badge pages never finish loading unless the load is aborted.
      fetch: (url: string, init?: RequestInit) => {
        if (isPrivateAppsUrl(url)) return Promise.resolve(privateAppsResponse());
        pageLoads++;
        return new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        );
      },
    });
    const model = await AppModel.create(deps);
    void model.start();
    await until(() => model.getState().phase === "scanning" && pageLoads > 0);
    expect(await model.quit()).toBe(true);
    expect(model.getState().phase).toBe("stopped");
    expect(client.played.at(-1) ?? []).toEqual([]);
    expect(client.loggedOff).toBe(true);
  });

  test("the first open waits for /start", async () => {
    const deps = await signedIn();
    const model = await AppModel.create(deps);
    await model.open();
    expect(model.getState().phase).toBe("ready");
    expect(model.getState().account).toBe("alice");
  });

  test("quitting while idling makes the next open idle again", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const first = await AppModel.create(deps);
    await first.start();
    await until(() => first.getState().phase === "idling");
    await first.quit();

    const second = await AppModel.create(deps);
    await second.open();
    await until(() => second.getState().phase === "idling");
    await second.quit();
  });

  test("quitting while paused or stopped makes the next open wait", async () => {
    const deps = await signedIn();
    const first = await AppModel.create(deps);
    await first.start();
    await until(() => first.getState().phase === "idling");
    first.pause();
    await until(() => first.getState().phase === "paused");
    await first.quit();

    const second = await AppModel.create(deps);
    await second.open();
    expect(second.getState().phase).toBe("ready");
    await second.quit();
  });
});

describe("interface", () => {
  test("draws the sign-in QR code into the log once", async () => {
    const session = new FakeAuthSession({ actionRequired: false, qrChallengeUrl: QR_URL });
    const model = await AppModel.create(await testDeps({ createAuthSession: () => session }));
    render(<App model={model} />);
    const done = model.login();
    const qrRows = () => model.getState().log.filter((l) => /[▀▄█]/.test(l.text)).length;
    await until(() => qrRows() > 0);
    const rows = qrRows();
    session.emit("remoteInteraction");
    await Bun.sleep(20);
    expect(qrRows()).toBe(rows);
    session.approve("alice");
    await done;
  });

  test("shows the status box and handles commands, keys and the quit question", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const model = await AppModel.create(deps);
    const ui = render(<App model={model} />);
    void model.start();
    const frame = () => plain(ui.lastFrame() ?? "");
    debugFrame = frame;
    await until(() => frame().includes("Idling Dota 2"));
    expect(frame()).toContain("next check");
    expect(frame()).toContain("4 drops left in 2 games");

    ui.stdin.write("p");
    await until(() => frame().includes("Paused. Press p to resume."));
    ui.stdin.write("p");
    await until(() => frame().includes("Idling Dota 2"));

    for (const ch of "/sort most-drops") ui.stdin.write(ch);
    await until(() => frame().includes("> /sort most-drops"));
    ui.stdin.write("\r");
    await until(() => model.getState().settings.sort === "most-drops");

    ui.stdin.write("q");
    await until(() => frame().includes("Quit?"));
    ui.stdin.write("n");
    await until(() => !frame().includes("Quit?"));
    expect(client.loggedOff).toBe(false);

    ui.stdin.write("\u0003");
    await until(() => frame().includes("Quit?"));
    ui.stdin.write("y");
    await until(() => client.loggedOff);
    expect(client.played.at(-1)).toEqual([]);
  });

  test("pressing q twice quits", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const model = await AppModel.create(deps);
    const ui = render(<App model={model} />);
    void model.start();
    const frame = () => plain(ui.lastFrame() ?? "");
    await until(() => frame().includes("Idling Dota 2"));
    ui.stdin.write("q");
    await until(() => frame().includes("Quit?"));
    ui.stdin.write("q");
    await until(() => client.loggedOff);
  });

  test("/blacklist opens the picker; Space and Enter save, Esc leaves it unsaved", async () => {
    const deps = await testDeps();
    await saveKnownGames(deps.paths.state, [
      { appId: 570, name: "Dota 2", cardsRemaining: 3, hoursPlayed: 10 },
      { appId: 440, name: "Team Fortress 2", cardsRemaining: 0, hoursPlayed: 1 },
    ]);
    const model = await AppModel.create(deps);
    const ui = render(<App model={model} />);
    const frame = () => plain(ui.lastFrame() ?? "");
    debugFrame = frame;
    const type = (text: string) => {
      for (const ch of text) ui.stdin.write(ch);
    };

    type("/blacklist");
    await until(() => frame().includes("> /blacklist"));
    ui.stdin.write("\r");
    await until(() => frame().includes("Blacklist: games never idled"));
    expect(frame()).toContain("[ ] Dota 2");
    expect(frame()).toContain("3 drops left");

    type("team");
    await until(() => frame().includes("filter: team"));
    expect(frame()).not.toContain("Dota 2");
    ui.stdin.write(" ");
    await until(() => frame().includes("[x] Team Fortress 2"));
    ui.stdin.write("\r");
    await until(() => model.getState().settings.blacklist.length === 1);
    expect(model.getState().settings.blacklist).toEqual([440]);
    await until(() => frame().includes("Saved the blacklist: added Team Fortress 2 (440)."));
    expect((await loadSettings(deps.paths.config)).blacklist).toEqual([440]);

    type("/blacklist");
    ui.stdin.write("\r");
    await until(() => frame().includes("[x] Team Fortress 2"));
    ui.stdin.write("q");
    ui.stdin.write(" ");
    ui.stdin.write("\u001b");
    await until(() => frame().includes("Closed the blacklist without saving."));
    expect(model.getState().settings.blacklist).toEqual([440]);
  });

  test("Tab completes game names after /blacklist add", async () => {
    const deps = await testDeps();
    await saveKnownGames(deps.paths.state, [
      { appId: 570, name: "Dota 2", cardsRemaining: 3, hoursPlayed: 10 },
    ]);
    const model = await AppModel.create(deps);
    const ui = render(<App model={model} />);
    const frame = () => plain(ui.lastFrame() ?? "");
    debugFrame = frame;
    for (const ch of "/blacklist add do") ui.stdin.write(ch);
    await until(() => frame().includes("/blacklist add Dota 2"));
    ui.stdin.write("\t");
    await until(() => frame().includes("> /blacklist add Dota 2"));
    ui.stdin.write("\r");
    await until(() => model.getState().settings.blacklist.includes(570));
  });

  test("typing / lists matching commands", async () => {
    const model = await AppModel.create(await testDeps());
    const ui = render(<App model={model} />);
    ui.stdin.write("/");
    ui.stdin.write("s");
    await until(() => plain(ui.lastFrame() ?? "").includes("/skip"));
    const frame = plain(ui.lastFrame() ?? "");
    expect(frame).toContain("/start");
    expect(frame).toContain("/settings");
    expect(frame).not.toContain("/pause");
  });

  test("the log fills the screen and scrolls back with PgUp", async () => {
    const model = await AppModel.create(await testDeps());
    for (let i = 0; i < 100; i++) model.log(`line ${i}`);
    const ui = render(<App model={model} />);
    const frame = () => plain(ui.lastFrame() ?? "");
    await until(() => frame().includes("line 99"));
    expect(frame()).not.toContain("line 10 ");
    ui.stdin.write("\u001b[5~");
    await until(() => frame().includes("scrolled back"));
    expect(frame()).not.toContain("line 99");
    ui.stdin.write("\u001b[F");
    await until(() => frame().includes("line 99"));
  });

  test("long lines wrap instead of being cut, and the newest line stays at the bottom", async () => {
    const model = await AppModel.create(await testDeps());
    for (let i = 0; i < 50; i++) model.log(`line ${i}`);
    const long = Array.from({ length: 30 }, (_, i) => `Game number ${i}`).join(", ");
    model.log(`Idling 30 games together: ${long}.`);
    model.log("the newest line");
    const ui = render(<App model={model} />);
    const frame = () => plain(ui.lastFrame() ?? "");
    resize(ui, 40, 40);
    // The status box border is as wide as the window.
    await until(() => frame().includes("╭") && !frame().includes("─".repeat(41)));
    const rows = frame().split("\n");
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(40);
    const log = rows.join(" ").replace(/ +/g, " ");
    for (let i = 0; i < 30; i++) expect(log).toContain(`Game number ${i},`.replace("29,", "29."));
    expect(rows.findIndex((row) => row.includes("the newest line"))).toBe(
      rows.findIndex((row) => row.startsWith("╭")) - 1,
    );
    expect(frame()).toContain("/ commands");

    ui.stdin.write("\u001b[5~");
    await until(() => frame().includes("scrolled back"));
    expect(frame()).not.toContain("the newest line");
  });

  test("the banner stays at the top when the window has room", async () => {
    const model = await AppModel.create(await testDeps());
    for (let i = 0; i < 100; i++) model.log(`line ${i}`);
    const ui = render(<App model={model} version="9.9.9" />);
    const frame = () => plain(ui.lastFrame() ?? "");
    resize(ui, 100, 30);
    await until(() => frame().includes("Reborn 9.9.9"));
    expect(frame().split("\n")[0]).toContain("___");
    expect(frame()).toContain("line 99");

    ui.stdin.write("\u001b[5~");
    await until(() => frame().includes("scrolled back"));
    expect(frame()).not.toContain("Reborn 9.9.9");
    expect(frame()).toContain("___");
    ui.stdin.write("\u001b[F");
    await until(() => frame().includes("Reborn 9.9.9"));

    resize(ui, 100, 20);
    await until(() => !frame().includes("Reborn 9.9.9"));
    expect(frame().split("\n")[0]).toBe("Idle Master");
    expect(frame()).toContain("line 99");

    resize(ui, 40, 30);
    await until(() => frame().split("\n")[0] === "Idle Master");
    expect(frame()).not.toContain("___");
  });

  test("v switches to full game lists, for old lines too, and it is remembered", async () => {
    const deps = await testDeps();
    const model = await AppModel.create(deps);
    model.log(
      "Idling 5 games together: A, B, C and 2 more.",
      "normal",
      "Idling 5 games together: A, B, C, D, E.",
    );
    const ui = render(<App model={model} />);
    const frame = () => plain(ui.lastFrame() ?? "");
    await until(() => frame().includes("and 2 more"));
    expect(frame()).toContain("v verbose ·");

    ui.stdin.write("v");
    await until(() => frame().includes("A, B, C, D, E."));
    expect(frame()).not.toContain("and 2 more");
    expect(frame()).toContain("v verbose (on)");
    await until(() => savedUi(deps).includes('"verbose": true'));
    expect((await AppModel.create(deps)).getState().verbose).toBe(true);

    for (const ch of "/verbose") ui.stdin.write(ch);
    await until(() => frame().includes("> /verbose"));
    ui.stdin.write("\r");
    await until(() => frame().includes("and 2 more"));
    await model.quit();
    expect((await AppModel.create(deps)).getState().verbose).toBe(false);
  });

  test("verbose mode shows badge pages, scanned games and why games were picked", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ createSteamClient: () => client });
    const model = await AppModel.create(deps);
    const ui = render(<App model={model} />);
    resize(ui, 140, 60);
    void model.start();
    const frame = () => plain(ui.lastFrame() ?? "");
    await until(() => frame().includes("Idling Dota 2"));
    expect(frame()).not.toContain("Reading badge page");
    expect(model.getState().log.some((l) => l.text.includes("Reading badge page 1"))).toBe(true);

    ui.stdin.write("v");
    await until(() => frame().includes("Reading badge page 1"));
    expect(frame()).toContain("Games with drops, in idle order:");
    expect(frame()).toContain("Dota 2 (570):");
    expect(frame()).toMatch(/idles alone|idle together/);
    await model.quit();
  });
});
