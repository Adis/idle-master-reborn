import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { run } from "../src/cli.ts";
import type { Deps } from "../src/commands/deps.ts";
import { idleCommand } from "../src/commands/idle.ts";
import { configCommand, listCommand } from "../src/commands/settings.ts";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "../src/config/settings.ts";
import { saveKnownGames } from "../src/idle/known-games.ts";
import { saveSession } from "../src/steam/session/store.ts";
import {
  FakeClock,
  FakeSteamClient,
  fakeToken,
  isPrivateAppsUrl,
  privateAppsResponse,
  STEAM_ID,
  testDeps,
} from "./helpers/fakes.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
const badges = fixture("synthetic-badges-p1.html").replace(
  /<a class="page(link|btn)"[^>]*>[^<]*<\/a>/g,
  "",
);
const gamecards = fixture("synthetic-gamecards.html");
const noDrops = fixture("synthetic-badges-last.html").replace(
  "2 card drops remaining",
  "No card drops remaining",
);

async function signedIn(overrides: Partial<Deps> = {}) {
  const deps = await testDeps(overrides);
  await saveSession(deps.paths.config, {
    accountName: "alice",
    steamId: STEAM_ID,
    refreshToken: fakeToken(new Date("2027-07-01T00:00:00Z")),
    savedAt: "2026-12-01T00:00:00.000Z",
  });
  return deps;
}

const pages =
  (badgePage: string, privateIds: number[] = []) =>
  async (url: string) =>
    isPrivateAppsUrl(url)
      ? privateAppsResponse(privateIds)
      : new Response(url.includes("/gamecards/") ? gamecards : badgePage);

/** Strips the "[hh:mm:ss] " prefix. */
const messages = (lines: string[]) => lines.map((l) => l.replace(/^\[\d\d:\d\d:\d\d\] /, ""));

describe("idle", () => {
  test("refuses to start while another Idle Master idles, and leaves its lock", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ fetch: pages(noDrops), createSteamClient: () => client });
    // process.ppid is a process that is running, but not this one.
    const holder = { pid: process.ppid, by: "the desktop app", startedAt: "2026-12-21T09:00:00Z" };
    await mkdir(deps.paths.state, { recursive: true });
    await writeFile(join(deps.paths.state, "idle.lock"), JSON.stringify(holder));
    expect(await idleCommand(deps)).toBe(1);
    expect(deps.lines).toHaveLength(1);
    expect(deps.lines[0]).toMatch(
      new RegExp(
        `^Already idling in another Idle Master \\(the desktop app, process ${process.ppid}, `,
      ),
    );
    expect(client.played).toEqual([]);
    expect(JSON.parse(await readFile(join(deps.paths.state, "idle.lock"), "utf8"))).toEqual(holder);
  });

  test("holds the lock while idling and removes it after", async () => {
    const deps = await signedIn({ fetch: pages(noDrops) });
    let heldDuringRun = false;
    deps.out = (line) => {
      if (existsSync(join(deps.paths.state, "idle.lock"))) heldDuringRun = true;
      deps.lines.push(line);
    };
    expect(await idleCommand(deps)).toBe(0);
    expect(heldDuringRun).toBe(true);
    expect(existsSync(join(deps.paths.state, "idle.lock"))).toBe(false);
  });

  test("needs a saved session", async () => {
    const deps = await testDeps();
    expect(await idleCommand(deps)).toBe(1);
    expect(deps.lines).toEqual(["Not signed in. Run `idle-master login`."]);
  });

  test("finishes at once when no drops are left, and stops playing", async () => {
    const client = new FakeSteamClient();
    const deps = await signedIn({ fetch: pages(noDrops), createSteamClient: () => client });
    expect(await idleCommand(deps)).toBe(0);
    expect(deps.lines.every((l) => /^\[\d\d:\d\d:\d\d\] /.test(l))).toBe(true);
    expect(messages(deps.lines)).toEqual([
      "Signed in as Alice. Mode: default.",
      "Found 0 games with 0 card drops left.",
      "All card drops collected. Nothing left to idle.",
    ]);
    expect(client.played).toEqual([[]]);
    expect(client.loggedOff).toBe(true);
  });

  test("idles until Ctrl+C, then stops cleanly", async () => {
    const client = new FakeSteamClient();
    const clock = new FakeClock();
    let interrupt = () => {};
    // Press Ctrl+C after the first card page check.
    clock.onSleep = () => {
      if (clock.time > 15 * 60_000) interrupt();
    };
    const deps = await signedIn({
      fetch: pages(badges),
      createSteamClient: () => client,
      clock,
      onInterrupt: (handler) => {
        interrupt = handler;
        return () => {};
      },
    });
    expect(await idleCommand(deps)).toBe(0);
    const out = messages(deps.lines);
    expect(out).toContain("Found 2 games with 4 card drops left.");
    expect(out).toContain("Idling Dota 2 (3 drops left). Next check in 15 min.");
    expect(out).toContain("Card dropped: Dota 2 (+1, 2 left).");
    expect(out.slice(-3)).toEqual([
      "Stopping… press Ctrl+C again to quit at once.",
      "Stopped.",
      "This run: 15 min idled, 1 card dropped, 0 games finished",
    ]);
    expect(JSON.parse(await readFile(join(deps.paths.state, "stats.json"), "utf8"))).toEqual({
      allTime: { idledMs: 15 * 60_000, cardsDropped: 1, gamesFinished: 0, runs: 1 },
    });
    expect(client.played).toEqual([[570], []]);
  });

  test("leaves blacklisted games out", async () => {
    const client = new FakeSteamClient();
    const clock = new FakeClock();
    let interrupt = () => {};
    clock.onSleep = () => interrupt();
    const deps = await signedIn({
      fetch: pages(badges),
      createSteamClient: () => client,
      clock,
      onInterrupt: (handler) => {
        interrupt = handler;
        return () => {};
      },
    });
    await saveSettings(deps.paths.config, { ...DEFAULT_SETTINGS, blacklist: [570] });
    await idleCommand(deps);
    expect(messages(deps.lines)).toContain("Found 1 game with 1 card drop left.");
    expect(client.played[0]).toEqual([1145360]);
  });

  test("--mode whitelist idles the whitelist", async () => {
    const client = new FakeSteamClient();
    const clock = new FakeClock();
    let interrupt = () => {};
    clock.onSleep = () => interrupt();
    const deps = await signedIn({
      createSteamClient: () => client,
      clock,
      onInterrupt: (handler) => {
        interrupt = handler;
        return () => {};
      },
    });
    await saveSettings(deps.paths.config, { ...DEFAULT_SETTINGS, whitelist: [440, 730] });
    expect(await idleCommand(deps, { mode: "whitelist" })).toBe(0);
    expect(client.played[0]).toEqual([440, 730]);
  });

  test("an empty whitelist is explained", async () => {
    const deps = await signedIn();
    expect(await idleCommand(deps, { mode: "whitelist" })).toBe(1);
    expect(deps.lines[0]).toMatch(/whitelist is empty/);
  });

  test("a rejected session ends with a hint to sign in again", async () => {
    const deps = await signedIn({ createSteamClient: () => new FakeSteamClient(27) });
    expect(await idleCommand(deps)).toBe(1);
    expect(messages(deps.lines)).toEqual([
      "Steam rejected the saved session. Run `idle-master login` to sign in again.",
    ]);
  });
});

describe("blacklist and whitelist", () => {
  test("add, list and remove", async () => {
    const deps = await testDeps();
    await listCommand(deps, "blacklist", "add", ["570", "440", "570"]);
    await listCommand(deps, "blacklist", "list", []);
    await listCommand(deps, "blacklist", "remove", ["440", "10"]);
    expect(deps.lines).toEqual([
      "Added 570 to the blacklist.",
      "Added 440 to the blacklist.",
      "570 is already on the blacklist.",
      "blacklist (never idled): 570, 440",
      "Removed 440 from the blacklist.",
      "10 was not on the blacklist.",
    ]);
    expect((await loadSettings(deps.paths.config)).blacklist).toEqual([570]);
  });

  test("takes game names from earlier scans and shows them", async () => {
    const deps = await testDeps();
    await saveKnownGames(deps.paths.state, [
      { appId: 570, name: "Dota 2", cardsRemaining: 3, hoursPlayed: 1 },
      { appId: 220, name: "Half-Life 2", cardsRemaining: 0, hoursPlayed: 2 },
      { appId: 340, name: "Half-Life 2: Lost Coast", cardsRemaining: 0, hoursPlayed: 0 },
    ]);
    expect(await listCommand(deps, "blacklist", "add", ["dota", "2"])).toBe(0);
    expect(await listCommand(deps, "blacklist", "add", ["halflife"])).toBe(1);
    expect(await listCommand(deps, "blacklist", "add", ["Half-Life", "2"])).toBe(0);
    expect(await listCommand(deps, "blacklist", "add", ["portal"])).toBe(1);
    await listCommand(deps, "blacklist", "add", ["440"]);
    await listCommand(deps, "blacklist", "list", []);
    expect(await listCommand(deps, "blacklist", "remove", ["lost"])).toBe(1);
    await listCommand(deps, "blacklist", "remove", ["half"]);
    expect(deps.lines).toEqual([
      "Added Dota 2 (570) to the blacklist.",
      "'halflife' could be Half-Life 2 (220), Half-Life 2: Lost Coast (340). Give more of the name or the app ID.",
      "Added Half-Life 2 (220) to the blacklist.",
      "No game called 'portal'. Use the app ID, or a name from the last scan.",
      "Added 440 to the blacklist.",
      "blacklist (never idled): Dota 2 (570), Half-Life 2 (220), 440",
      "No game called 'lost'. Use the app ID, or a name from the last scan.",
      "Removed Half-Life 2 (220) from the blacklist.",
    ]);
    expect((await loadSettings(deps.paths.config)).blacklist).toEqual([570, 440]);
  });

  test("a name with no scan yet says where names come from", async () => {
    const deps = await testDeps();
    expect(await listCommand(deps, "blacklist", "add", ["dota"])).toBe(1);
    expect(deps.lines[0]).toMatch(/no game names are known yet/);
  });

  test("an empty list says so", async () => {
    const deps = await testDeps();
    await listCommand(deps, "whitelist", "list", []);
    expect(deps.lines).toEqual(["The whitelist is empty."]);
  });

  test("bad input is a usage error and changes nothing", async () => {
    const deps = await testDeps();
    const cli = (args: string[]) => run(args, () => deps);
    expect((await cli(["blacklist", "add"])).exitCode).toBe(2);
    expect((await cli(["whitelist"])).exitCode).toBe(2);
    expect((await cli(["whitelist", "list", "570"])).exitCode).toBe(2);
    await expect(readFile(join(deps.paths.config, "config.json"))).rejects.toThrow();
  });
});

describe("cli", () => {
  test("rejects unknown modes and --mode on other commands", async () => {
    expect((await run(["idle", "--mode", "turbo"])).stderr).toMatch(/Unknown mode 'turbo'/);
    expect((await run(["games", "--mode", "fast"])).exitCode).toBe(2);
  });

  test("config shows the settings and the file", async () => {
    const deps = await testDeps();
    await configCommand(deps);
    expect(deps.lines[0]).toBe(`Settings file: ${join(deps.paths.config, "config.json")}`);
    expect(deps.lines).toContain("mode       default");
    expect(deps.lines).toContain("blacklist  (empty)");
  });
});
