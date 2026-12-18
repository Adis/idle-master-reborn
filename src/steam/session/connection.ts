import type { EventEmitter } from "node:events";
import SteamUser from "steam-user";
import { isClientRefreshToken } from "./token.ts";

/** EResult codes that mean the saved refresh token no longer works. */
const SESSION_REJECTED = new Set([5, 15, 26, 27, 121]); // InvalidPassword, AccessDenied, Revoked, Expired, InvalidSignature

export const CONNECT_TIMEOUT_MS = 30_000;

/** The part of steam-user's client that the app uses. */
export interface SteamClient extends Pick<EventEmitter, "on" | "once" | "off"> {
  logOn(details: { refreshToken: string; machineName?: string }): void;
  logOff(): void;
  /** Replaces the games Steam shows as being played. */
  gamesPlayed(appIds: number[]): void;
  /** Asks for new website cookies; they arrive in a `webSession` event. */
  webLogOn(): void;
}

/** EResult for "the account signed in somewhere else", which ends our connection. */
export const LOGGED_IN_ELSEWHERE = 6;

export type SteamClientFactory = () => SteamClient;

export const createSteamClient: SteamClientFactory = () =>
  new SteamUser({
    autoRelogin: false,
    renewRefreshTokens: true,
    // Keep steam-user from writing its own cache files.
    dataDirectory: null,
  }) as unknown as SteamClient;

export interface Connected {
  steamId: string;
  personaName: string | null;
  /** Cookies for steamcommunity.com, as "name=value" strings. */
  cookies: string[];
}

export class SessionRejectedError extends Error {
  override name = "SessionRejectedError";
  constructor() {
    super("Steam rejected the saved session. Run `idle-master login` to sign in again.");
  }
}

export class ConnectionError extends Error {
  override name = "ConnectionError";
}

export interface ConnectOptions {
  refreshToken: string;
  machineName: string;
  /** Called when Steam issues a new refresh token, so it can be saved. */
  onRefreshToken?: (token: string) => void;
  timeoutMs?: number;
}

/**
 * Signs in to the Steam network with a refresh token and waits until the website
 * cookies arrive. The client stays connected; call `client.logOff()` when done.
 */
export function connect(client: SteamClient, options: ConnectOptions): Promise<Connected> {
  if (!isClientRefreshToken(options.refreshToken)) {
    return Promise.reject(new SessionRejectedError());
  }
  return new Promise((resolve, reject) => {
    let steamId: string | null = null;
    let personaName: string | null = null;

    const timer = setTimeout(() => {
      cleanup();
      reject(
        new ConnectionError("Timed out connecting to Steam. Check your network and try again."),
      );
    }, options.timeoutMs ?? CONNECT_TIMEOUT_MS);

    const onLoggedOn = () => {
      const id = (client as unknown as { steamID?: { getSteamID64(): string } }).steamID;
      steamId = id?.getSteamID64() ?? null;
    };
    const onAccountInfo = (name: string) => {
      personaName = name;
    };
    const onWebSession = (_sessionId: string, cookies: string[]) => {
      cleanup();
      if (!steamId) {
        reject(new ConnectionError("Steam sent website cookies before signing in."));
        return;
      }
      resolve({ steamId, personaName, cookies });
    };
    const onError = (error: Error & { eresult?: number }) => {
      cleanup();
      reject(
        error.eresult !== undefined && SESSION_REJECTED.has(error.eresult)
          ? new SessionRejectedError()
          : new ConnectionError(`Could not connect to Steam: ${error.message}`),
      );
    };
    const onRefreshToken = (token: string) => options.onRefreshToken?.(token);

    function cleanup() {
      clearTimeout(timer);
      client.off("loggedOn", onLoggedOn);
      client.off("accountInfo", onAccountInfo);
      client.off("webSession", onWebSession);
      client.off("error", onError);
    }

    client.on("loggedOn", onLoggedOn);
    client.on("accountInfo", onAccountInfo);
    client.on("webSession", onWebSession);
    client.on("error", onError);
    // Stays registered: renewals can arrive after the connection is up.
    client.on("refreshToken", onRefreshToken);
    client.logOn({ refreshToken: options.refreshToken, machineName: options.machineName });
  });
}
