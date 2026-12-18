import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli.ts";
import { gamesCommand } from "../src/commands/games.ts";
import { DEFAULT_SETTINGS, saveSettings } from "../src/config/settings.ts";
import { loadKnownGames } from "../src/idle/known-games.ts";
import { saveSession } from "../src/steam/session/store.ts";
import {
  FakeSteamClient,
  fakeToken,
  isPrivateAppsUrl,
  privateAppsResponse,
  STEAM_ID,
  testDeps,
} from "./helpers/fakes.ts";

const last = readFileSync(join(import.meta.dir, "fixtures", "synthetic-badges-last.html"), "utf8");
const page1 = readFileSync(join(import.meta.dir, "fixtures", "synthetic-badges-p1.html"), "utf8")
  // One page only, to keep the output short.
  .replace(/<a class="page(link|btn)"[^>]*>[^<]*<\/a>/g, "");

async function signedIn(html = page1, overrides = {}) {
  const deps = await testDeps({
    fetch: async (url: string) =>
      isPrivateAppsUrl(url) ? privateAppsResponse() : new Response(html),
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

describe("games", () => {
  test("lists games with drops left and a total", async () => {
    const deps = await signedIn();
    expect(await gamesCommand(deps, { all: false })).toBe(0);
    expect(deps.lines).toEqual([
      "Reading badge page…",
      "",
      "Game              App ID   Hours  Drops left",
      "───────────────  ───────  ──────  ──────────",
      "Dota 2               570  1234.5           3",
      "Hades & Friends  1145360     0.0           1",
      "",
      "2 games with 4 card drops left.",
    ]);
  });

  test("remembers every game with cards for names in lists", async () => {
    const deps = await signedIn();
    await saveSettings(deps.paths.config, { ...DEFAULT_SETTINGS, blacklist: [570] });
    await gamesCommand(deps, { all: false });
    const known = await loadKnownGames(deps.paths.state);
    expect(known.map((g) => g.appId)).toContain(570);
    expect(known.map((g) => g.name)).toContain("Team Fortress 2");
    expect(known.map((g) => g.appId)).not.toContain(753);
  });

  test("--all also lists games without drops", async () => {
    const deps = await signedIn();
    await gamesCommand(deps, { all: true });
    expect(deps.lines.some((l) => l.startsWith("Team Fortress 2"))).toBe(true);
    expect(deps.lines.at(-1)).toBe("2 games with 4 card drops left.");
  });

  test("lists blacklisted and private games it skipped", async () => {
    const deps = await signedIn(page1, {
      fetch: async (url: string) =>
        isPrivateAppsUrl(url) ? privateAppsResponse([1145360]) : new Response(page1),
    });
    await saveSettings(deps.paths.config, { ...DEFAULT_SETTINGS, blacklist: [570] });
    await gamesCommand(deps, { all: false });
    expect(deps.lines).toEqual([
      "Reading badge page…",
      "",
      "No card drops left. Nothing to idle.",
      "",
      "Skipped (2):",
      "Game              App ID  Drops left  Why",
      "───────────────  ───────  ──────────  ───────────",
      "Dota 2               570           3  blacklisted",
      "Hades & Friends  1145360           1  private",
    ]);
  });

  test("says so when nothing is left to idle", async () => {
    const deps = await signedIn(last.replace("2 card drops remaining", "No card drops remaining"));
    expect(await gamesCommand(deps, { all: false })).toBe(0);
    expect(deps.lines.at(-1)).toBe("No card drops left. Nothing to idle.");
  });

  test("--save-pages writes the raw pages", async () => {
    const deps = await signedIn();
    const dir = join(await mkdtemp(join(tmpdir(), "idle-master-pages-")), "pages");
    await gamesCommand(deps, { all: false, savePages: dir });
    expect(await readdir(dir)).toEqual(["badges-p1.html"]);
    expect(deps.lines.some((l) => l.includes("profile name and avatar"))).toBe(true);
  });

  test("needs a saved session", async () => {
    const deps = await testDeps();
    expect(await gamesCommand(deps, { all: false })).toBe(1);
  });

  test("a rejected session asks to sign in again", async () => {
    const deps = await signedIn(page1, { createSteamClient: () => new FakeSteamClient(27) });
    expect(await gamesCommand(deps, { all: false })).toBe(1);
    expect(deps.lines.at(-1)).toContain("idle-master login");
  });
});

test("cli passes games flags and refuses them elsewhere", async () => {
  const deps = await signedIn();
  expect((await run(["games", "--all"], () => deps)).exitCode).toBe(0);
  expect(deps.lines.some((l) => l.startsWith("Team Fortress 2"))).toBe(true);
  expect((await run(["whoami", "--all"])).exitCode).toBe(2);
  expect((await run(["login", "--save-pages", "x"])).exitCode).toBe(2);
});
