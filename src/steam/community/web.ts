export const COMMUNITY_URL = "https://steamcommunity.com";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Turns steam-user's "name=value" cookie strings into one Cookie header. */
export function cookieHeader(cookies: string[]): string {
  return cookies
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.includes("="))
    .join("; ");
}

/**
 * Steam pages set `g_steamID` to the viewer's Steam ID when signed in, and to `false`
 * when not. A page for the right account is the sign-in proof.
 */
export function pageSignedInAs(html: string): string | null {
  const match = /g_steamID\s*=\s*"(\d{17})"/.exec(html);
  return match?.[1] ?? null;
}

/** Talks to steamcommunity.com as the signed-in user. */
/**
 * The Web API access token inside the steamLoginSecure cookie, which looks like
 * `<steamid>%7C%7C<jwt>`. Null when the cookie is missing.
 */
export function accessTokenFromCookies(cookies: string[]): string | null {
  for (const cookie of cookies) {
    const match = /^\s*steamLoginSecure=([^;]+)/.exec(cookie);
    if (!match?.[1]) continue;
    const token = decodeURIComponent(match[1]).split("||")[1];
    if (token) return token;
  }
  return null;
}

export class CommunityClient {
  #cookie: string;
  #accessToken: string | null;

  constructor(
    readonly steamId: string,
    cookies: string[],
    private readonly fetcher: Fetch = fetch,
  ) {
    this.#cookie = cookieHeader(cookies);
    this.#accessToken = accessTokenFromCookies(cookies);
  }

  /** The Web API access token from the current cookies. */
  get accessToken(): string | null {
    return this.#accessToken;
  }

  /** Fetches a URL outside steamcommunity.com, such as the Web API. */
  fetchUrl(url: string): Promise<Response> {
    return this.fetcher(url);
  }

  /** Replaces the cookies, after Steam renewed the web session. */
  setCookies(cookies: string[]): void {
    this.#cookie = cookieHeader(cookies);
    this.#accessToken = accessTokenFromCookies(cookies);
  }

  get profileUrl(): string {
    return `${COMMUNITY_URL}/profiles/${this.steamId}`;
  }

  /**
   * Loads a page under the profile, such as `/badges/?p=2`. Always asks for English so
   * the text and number formats the parsers expect don't depend on the account's language.
   */
  async getProfilePage(path: string, signal?: AbortSignal): Promise<string> {
    const url = new URL(`${this.profileUrl}${path}`);
    url.searchParams.set("l", "english");
    const response = await this.fetcher(url.toString(), {
      headers: { Cookie: this.#cookie },
      redirect: "follow",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      throw new Error(`steamcommunity.com answered ${response.status} for ${path}`);
    }
    return response.text();
  }

  /** True when the badge page loads signed in as this account. */
  async badgePageSignedIn(): Promise<boolean> {
    const html = await this.getProfilePage("/badges/");
    return pageSignedInAs(html) === this.steamId;
  }
}
