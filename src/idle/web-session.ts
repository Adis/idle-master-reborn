import { NotSignedInError } from "../steam/community/scanner.ts";
import type { CommunityClient } from "../steam/community/web.ts";
import type { SteamClient } from "../steam/session/connection.ts";
import type { Clock } from "./clock.ts";

const HOUR = 60 * 60_000;

/** Website cookies older than this are renewed before the next page load. */
export const COOKIE_MAX_AGE_MS = 12 * HOUR;
export const WEB_SESSION_TIMEOUT_MS = 30_000;

export class WebSessionError extends Error {
  override name = "WebSessionError";
}

/**
 * Keeps the steamcommunity.com cookies fresh. They last about a day, so they are renewed
 * through the Steam connection when older than 12 hours, and once more when a page comes
 * back signed out.
 */
export class WebSessionKeeper {
  #cookiesAt: number;

  constructor(
    private readonly client: SteamClient,
    private readonly community: CommunityClient,
    private readonly clock: Clock,
    private readonly options: { maxAgeMs?: number; timeoutMs?: number } = {},
  ) {
    this.#cookiesAt = clock.now();
  }

  /** Uses cookies that arrived some other way, such as after a reconnect. */
  update(cookies: string[]): void {
    this.community.setCookies(cookies);
    this.#cookiesAt = this.clock.now();
  }

  /** Runs a page load with fresh cookies, renewing and retrying once if signed out. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.clock.now() - this.#cookiesAt >= (this.options.maxAgeMs ?? COOKIE_MAX_AGE_MS)) {
      await this.refresh();
    }
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof NotSignedInError)) throw error;
      await this.refresh();
      return work();
    }
  }

  /** Asks Steam for new website cookies and waits for them. */
  async refresh(): Promise<void> {
    const timeout = new AbortController();
    const cookies = await new Promise<string[]>((resolve, reject) => {
      const onWebSession = (_sessionId: string, cookies: string[]) => {
        timeout.abort();
        resolve(cookies);
      };
      this.client.once("webSession", onWebSession);
      this.clock.sleep(this.options.timeoutMs ?? WEB_SESSION_TIMEOUT_MS, timeout.signal).then(
        () => {
          this.client.off("webSession", onWebSession);
          reject(new WebSessionError("Steam did not renew the website session in time."));
        },
        () => {},
      );
      this.client.webLogOn();
    });
    this.update(cookies);
  }
}
