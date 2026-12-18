import { expect, test } from "bun:test";
import {
  fetchPrivateAppIds,
  PrivateAppsError,
  parsePrivateAppList,
} from "../../src/steam/community/private-apps.ts";
import { accessTokenFromCookies, CommunityClient } from "../../src/steam/community/web.ts";
import { STEAM_ID } from "../helpers/fakes.ts";

test("reads the access token from the steamLoginSecure cookie", () => {
  expect(
    accessTokenFromCookies(["sessionid=x", `steamLoginSecure=${STEAM_ID}%7C%7Cjwt.a.b; Path=/`]),
  ).toBe("jwt.a.b");
  expect(accessTokenFromCookies([`steamLoginSecure=${STEAM_ID}||plain`])).toBe("plain");
  expect(accessTokenFromCookies(["sessionid=x"])).toBeNull();
  expect(accessTokenFromCookies(["steamLoginSecure=nopipes"])).toBeNull();
});

test("the client follows renewed cookies", () => {
  const c = new CommunityClient(STEAM_ID, [`steamLoginSecure=${STEAM_ID}%7C%7Cold`]);
  expect(c.accessToken).toBe("old");
  c.setCookies([`steamLoginSecure=${STEAM_ID}%7C%7Cnew`]);
  expect(c.accessToken).toBe("new");
});

test("parses Steam's private app list", () => {
  expect(parsePrivateAppList({ response: { private_apps: { appids: [570, 440] } } })).toEqual([
    570, 440,
  ]);
  expect(parsePrivateAppList({ response: {} })).toEqual([]);
  expect(parsePrivateAppList({ response: { private_apps: {} } })).toEqual([]);
  expect(
    parsePrivateAppList({ response: { private_apps: { appids: [1, "x", -2, 3.5] } } }),
  ).toEqual([1]);
  expect(() => parsePrivateAppList({})).toThrow(PrivateAppsError);
  expect(() => parsePrivateAppList({ response: { private_apps: { appids: 5 } } })).toThrow(
    PrivateAppsError,
  );
});

test("asks the Web API with the access token", async () => {
  const urls: string[] = [];
  const c = new CommunityClient(
    STEAM_ID,
    [`steamLoginSecure=${STEAM_ID}%7C%7Ctok`],
    async (url) => {
      urls.push(url);
      return Response.json({ response: { private_apps: { appids: [570] } } });
    },
  );
  expect(await fetchPrivateAppIds(c)).toEqual([570]);
  expect(urls).toEqual([
    "https://api.steampowered.com/IAccountPrivateAppsService/GetPrivateAppList/v1/?access_token=tok",
  ]);
});

test("fails clearly without a token, on an HTTP error or on bad JSON", async () => {
  const none = new CommunityClient(STEAM_ID, ["sessionid=x"], async () => Response.json({}));
  await expect(fetchPrivateAppIds(none)).rejects.toThrow("no web access token");
  const cookies = [`steamLoginSecure=${STEAM_ID}%7C%7Ctok`];
  const denied = new CommunityClient(
    STEAM_ID,
    cookies,
    async () => new Response("", { status: 401 }),
  );
  await expect(fetchPrivateAppIds(denied)).rejects.toThrow("Steam answered 401");
  const html = new CommunityClient(STEAM_ID, cookies, async () => new Response("<html>"));
  await expect(fetchPrivateAppIds(html)).rejects.toThrow("not JSON");
});
