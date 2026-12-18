import { CommunityClient } from "../steam/community/web.ts";
import { type Connected, connect, type SteamClient } from "../steam/session/connection.ts";
import { type SavedSession, saveSession } from "../steam/session/store.ts";
import { deviceName } from "../steam/session/token.ts";
import type { Deps } from "./deps.ts";

export interface OpenSession {
  connected: Connected;
  community: CommunityClient;
  client: SteamClient;
  /** Signs in again with the saved session after the connection dropped. */
  reconnect: () => Promise<Connected>;
}

export interface SteamSessionHandle {
  session: OpenSession;
  /** Signs off and waits for any renewed refresh token to be saved. */
  close: () => Promise<void>;
}

/**
 * Connects to Steam with the saved session and keeps the connection open until close().
 * Renewed refresh tokens are saved as they arrive.
 */
export async function openSteamSession(
  deps: Deps,
  saved: SavedSession,
): Promise<SteamSessionHandle> {
  const client = deps.createSteamClient();
  // steam-user emits "error" when the connection ends for good. With no listener that
  // would crash the process, so keep one for the whole session. Others react to it.
  client.on("error", () => {});
  let pendingSave: Promise<void> = Promise.resolve();
  const options = {
    refreshToken: saved.refreshToken,
    machineName: deviceName(deps.hostname),
  };
  const close = async () => {
    client.logOff();
    await pendingSave;
  };
  try {
    const connected = await connect(client, {
      ...options,
      onRefreshToken: (refreshToken) => {
        options.refreshToken = refreshToken;
        pendingSave = pendingSave.then(() =>
          saveSession(deps.paths.config, {
            ...saved,
            refreshToken,
            savedAt: deps.now().toISOString(),
          }),
        );
      },
    });
    const community = new CommunityClient(connected.steamId, connected.cookies, deps.fetch);
    return {
      session: {
        connected,
        community,
        client,
        // The refresh-token listener from the first connect stays registered.
        reconnect: () => connect(client, { ...options }),
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Connects to Steam with the saved session, runs `work`, then signs off. */
export async function withSteamSession<T>(
  deps: Deps,
  saved: SavedSession,
  work: (session: OpenSession) => Promise<T>,
): Promise<T> {
  const handle = await openSteamSession(deps, saved);
  try {
    return await work(handle.session);
  } finally {
    await handle.close();
  }
}
