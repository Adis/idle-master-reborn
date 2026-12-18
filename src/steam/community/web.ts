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
export class CommunityClient {
  #cookie: string;

  constructor(
    readonly steamId: string,
    cookies: string[],
    private readonly fetcher: Fetch = fetch,
  ) {
    this.#cookie = cookieHeader(cookies);
  }

  /** Replaces the cookies, after Steam renewed the web session. */
  setCookies(cookies: string[]): void {
    this.#cookie = cookieHeader(cookies);
  }

  get profileUrl(): string {
    return `${COMMUNITY_URL}/profiles/${this.steamId}`;
  }

  /**
   * Loads a page under the profile, such as `/badges/?p=2`. Always asks for English so
   * the text and number formats the parsers expect don't depend on the account's language.
   */
  async getProfilePage(path: string): Promise<string> {
    const url = new URL(`${this.profileUrl}${path}`);
    url.searchParams.set("l", "english");
    const response = await this.fetcher(url.toString(), {
      headers: { Cookie: this.#cookie },
      redirect: "follow",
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
