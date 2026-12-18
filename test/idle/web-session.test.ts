import { describe, expect, test } from "bun:test";
import { COOKIE_MAX_AGE_MS, WebSessionKeeper } from "../../src/idle/web-session.ts";
import { NotSignedInError } from "../../src/steam/community/scanner.ts";
import { CommunityClient } from "../../src/steam/community/web.ts";
import { FakeClock, FakeSteamClient, STEAM_ID } from "../helpers/fakes.ts";

function setup() {
  const client = new FakeSteamClient();
  const clock = new FakeClock();
  const cookies: string[] = [];
  const community = new CommunityClient(STEAM_ID, ["steamLoginSecure=old"], async (_url, init) => {
    cookies.push(new Headers(init?.headers).get("Cookie") ?? "");
    return new Response("ok");
  });
  const keeper = new WebSessionKeeper(client, community, clock);
  return { client, clock, community, keeper, cookies };
}

describe("web session keeper", () => {
  test("uses the cookies it has while they are fresh", async () => {
    const { client, clock, community, keeper, cookies } = setup();
    clock.time = COOKIE_MAX_AGE_MS - 1;
    await keeper.run(() => community.getProfilePage("/badges/"));
    expect(client.webLogOnCalls).toBe(0);
    expect(cookies).toEqual(["steamLoginSecure=old"]);
  });

  test("renews cookies older than 12 hours before loading a page", async () => {
    const { client, clock, community, keeper, cookies } = setup();
    clock.time = COOKIE_MAX_AGE_MS;
    await keeper.run(() => community.getProfilePage("/badges/"));
    expect(client.webLogOnCalls).toBe(1);
    expect(cookies).toEqual(["sessionid=sid2; steamLoginSecure=renewed"]);
  });

  test("renews and tries once more when a page comes back signed out", async () => {
    const { client, keeper } = setup();
    let calls = 0;
    const result = await keeper.run(async () => {
      calls++;
      if (calls === 1) throw new NotSignedInError();
      return "page";
    });
    expect(result).toBe("page");
    expect(client.webLogOnCalls).toBe(1);
  });

  test("a second signed-out page is passed on", async () => {
    const { keeper } = setup();
    await expect(
      keeper.run(async () => {
        throw new NotSignedInError();
      }),
    ).rejects.toThrow(NotSignedInError);
  });

  test("fails when Steam doesn't send cookies in time", async () => {
    const { client, keeper } = setup();
    client.webLogOnCookies = null;
    await expect(keeper.refresh()).rejects.toThrow(/did not renew/);
  });
});
