import { expect, test } from "bun:test";
import { CommunityClient, cookieHeader, pageSignedInAs } from "../../src/steam/community/web.ts";
import { STEAM_ID, signedInBadgePage } from "../helpers/fakes.ts";

test("builds a Cookie header from steam-user cookies", () => {
  expect(cookieHeader(["sessionid=abc", "steamLoginSecure=x%7C%7Cy; Path=/; Secure", "junk"])).toBe(
    "sessionid=abc; steamLoginSecure=x%7C%7Cy",
  );
});

test("reads the signed-in Steam ID from a page", () => {
  expect(pageSignedInAs(signedInBadgePage())).toBe(STEAM_ID);
  expect(pageSignedInAs("<script>g_steamID = false;</script>")).toBeNull();
});

test("requests the badge page with the cookies", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = new CommunityClient(STEAM_ID, ["sessionid=abc"], async (url, init) => {
    calls.push({ url, ...(init ? { init } : {}) });
    return new Response(signedInBadgePage());
  });
  expect(await client.badgePageSignedIn()).toBe(true);
  expect(calls[0]?.url).toBe(`https://steamcommunity.com/profiles/${STEAM_ID}/badges/?l=english`);
  expect(calls[0]?.init?.headers).toEqual({ Cookie: "sessionid=abc" });
});

test("a page for someone else, or signed out, is not signed in", async () => {
  const other = new CommunityClient(
    STEAM_ID,
    [],
    async () => new Response(signedInBadgePage("76561198999999999")),
  );
  expect(await other.badgePageSignedIn()).toBe(false);
});

test("an HTTP error is reported", async () => {
  const client = new CommunityClient(STEAM_ID, [], async () => new Response("", { status: 503 }));
  await expect(client.badgePageSignedIn()).rejects.toThrow("503");
});
