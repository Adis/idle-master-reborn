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

/**
 * Connects to Steam with the saved session, runs `work`, then signs off. Renewed refresh
 * tokens are saved, and the save is awaited before returning because the CLI exits next.
 */
export async function withSteamSession<T>(
  deps: Deps,
  saved: SavedSession,
  work: (session: OpenSession) => Promise<T>,
): Promise<T> {
  const client = deps.createSteamClient();
  // steam-user emits "error" when the connection ends for good. With no listener that
  // would crash the process, so keep one for the whole session. Others react to it.
  const ignoreLateErrors = () => {};
  client.on("error", ignoreLateErrors);
  let pendingSave: Promise<void> = Promise.resolve();
  const options = {
    refreshToken: saved.refreshToken,
    machineName: deviceName(deps.hostname),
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
    return await work({
      connected,
      community,
      client,
      // The refresh-token listener from the first connect stays registered.
      reconnect: () => connect(client, { ...options }),
    });
  } finally {
    client.logOff();
    await pendingSave;
  }
}
