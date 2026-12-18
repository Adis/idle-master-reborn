import type { CommunityClient } from "./web.ts";

export const PRIVATE_APPS_URL =
  "https://api.steampowered.com/IAccountPrivateAppsService/GetPrivateAppList/v1/";

export class PrivateAppsError extends Error {
  override name = "PrivateAppsError";
}

/**
 * The app IDs the account marked as private in its Steam library. Uses Steam's
 * AccountPrivateApps.GetPrivateAppList call with the web sign-in's access token.
 */
export async function fetchPrivateAppIds(client: CommunityClient): Promise<number[]> {
  const token = client.accessToken;
  if (!token) throw new PrivateAppsError("no web access token in the sign-in cookies");
  const url = new URL(PRIVATE_APPS_URL);
  url.searchParams.set("access_token", token);
  const response = await client.fetchUrl(url.toString());
  if (!response.ok) throw new PrivateAppsError(`Steam answered ${response.status}`);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new PrivateAppsError("Steam's answer was not JSON");
  }
  return parsePrivateAppList(data);
}

/** `{"response":{"private_apps":{"appids":[1,2]}}}`; an account with none gets `{"response":{}}`. */
export function parsePrivateAppList(data: unknown): number[] {
  if (typeof data !== "object" || data === null || !("response" in data)) {
    throw new PrivateAppsError("unexpected answer from Steam");
  }
  const response = (data as { response: unknown }).response;
  if (typeof response !== "object" || response === null) {
    throw new PrivateAppsError("unexpected answer from Steam");
  }
  const appids = (response as { private_apps?: { appids?: unknown } }).private_apps?.appids;
  if (appids === undefined) return [];
  if (!Array.isArray(appids)) throw new PrivateAppsError("unexpected answer from Steam");
  return appids.filter((id): id is number => Number.isInteger(id) && id > 0);
}
