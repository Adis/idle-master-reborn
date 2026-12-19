import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkGame, NotSignedInError, scanBadges } from "../../src/steam/community/scanner.ts";
import { CommunityClient } from "../../src/steam/community/web.ts";
import { STEAM_ID } from "../helpers/fakes.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dir, "..", "fixtures", name), "utf8");
const page1 = fixture("synthetic-badges-p1.html");
const last = fixture("synthetic-badges-last.html");
const fast = { retryDelayMs: 0 };

/** A client whose pages come from a function of the requested URL. */
function client(respond: (url: URL) => Response | Promise<Response>) {
  const urls: string[] = [];
  const c = new CommunityClient(STEAM_ID, ["sessionid=x"], async (input) => {
    urls.push(input);
    return respond(new URL(input));
  });
  return { client: c, urls };
}

const pages = (url: URL) =>
  new Response(
    url.searchParams.get("p") === "1"
      ? page1
      : last.replace("730", `73${url.searchParams.get("p")}`),
  );

test("reads every page and drops the default skipped apps", async () => {
  const { client: c, urls } = client(pages);
  const seen: string[] = [];
  const games = await scanBadges(c, { ...fast, onPage: (p, n) => seen.push(`${p}/${n}`) });
  expect(seen).toEqual(["1/1", "2/3", "3/3"]);
  expect(urls.every((u) => u.includes("l=english"))).toBe(true);
  expect(games.map((g) => g.appId)).toEqual([570, 440, 1145360, 105600, 732, 733]);
});

test("skips extra app IDs", async () => {
  const { client: c } = client(pages);
  const games = await scanBadges(c, { ...fast, skipAppIds: [570, 732] });
  expect(games.map((g) => g.appId)).toEqual([440, 1145360, 105600, 733]);
});

test("hands each page's HTML to onHtml", async () => {
  const { client: c } = client(pages);
  const names: string[] = [];
  await scanBadges(c, { ...fast, onHtml: async (name) => void names.push(name) });
  expect(names).toEqual(["badges-p1.html", "badges-p2.html", "badges-p3.html"]);
});

test("retries a failed page load", async () => {
  let calls = 0;
  const { client: c } = client(() =>
    ++calls < 3 ? new Response("", { status: 502 }) : new Response(last),
  );
  expect((await scanBadges(c, fast)).map((g) => g.appId)).toEqual([730]);
  expect(calls).toBe(3);
});

test("gives up after three failed attempts", async () => {
  const { client: c } = client(() => new Response("", { status: 502 }));
  await expect(scanBadges(c, fast)).rejects.toThrow("502");
});

test("a signed-out page stops the scan at once", async () => {
  let calls = 0;
  const { client: c } = client(() => {
    calls++;
    return new Response(last.replace(STEAM_ID, "false"));
  });
  await expect(scanBadges(c, fast)).rejects.toBeInstanceOf(NotSignedInError);
  expect(calls).toBe(1);
});

test("checks one game's card page", async () => {
  const { client: c, urls } = client(() => new Response(fixture("synthetic-gamecards.html")));
  expect(await checkGame(c, 570, fast)).toEqual({ cardsRemaining: 2, hoursPlayed: 3.7 });
  expect(urls[0]).toBe(`https://steamcommunity.com/profiles/${STEAM_ID}/gamecards/570/?l=english`);
});

test("reports each failed attempt that will be tried again", async () => {
  let calls = 0;
  const { client: c } = client(() =>
    ++calls < 3 ? new Response("", { status: 502 }) : new Response(last),
  );
  const failures: string[] = [];
  await scanBadges(c, {
    ...fast,
    onAttemptFailed: (f) => failures.push(`${f.path} ${f.attempt}/${f.attempts}`),
  });
  expect(failures).toEqual(["/badges/?p=1 1/3", "/badges/?p=1 2/3"]);
});
