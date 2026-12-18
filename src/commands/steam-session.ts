import { CommunityClient } from "../steam/community/web.ts";
import { type Connected, connect } from "../steam/session/connection.ts";
import { type SavedSession, saveSession } from "../steam/session/store.ts";
import { deviceName } from "../steam/session/token.ts";
import type { Deps } from "./deps.ts";

export interface OpenSession {
  connected: Connected;
  community: CommunityClient;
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
  let pendingSave: Promise<void> = Promise.resolve();
  try {
    const connected = await connect(client, {
      refreshToken: saved.refreshToken,
      machineName: deviceName(deps.hostname),
      onRefreshToken: (refreshToken) => {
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
    return await work({ connected, community });
  } finally {
    client.logOff();
    await pendingSave;
  }
}
