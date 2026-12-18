import { SessionRejectedError } from "../steam/session/connection.ts";
import { loadSession } from "../steam/session/store.ts";
import { tokenExpiry } from "../steam/session/token.ts";
import type { Deps } from "./deps.ts";
import { withSteamSession } from "./steam-session.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function whoamiCommand(deps: Deps): Promise<number> {
  const saved = await loadSession(deps.paths.config);
  if (!saved) {
    deps.out("Not signed in. Run `idle-master login`.");
    return 1;
  }

  deps.out(`Account:  ${saved.accountName} (${saved.steamId})`);
  deps.out(`Session:  ${describeExpiry(tokenExpiry(saved.refreshToken), deps.now())}`);

  try {
    return await withSteamSession(deps, saved, async ({ connected, community }) => {
      deps.out(`Steam:    connected${connected.personaName ? ` as ${connected.personaName}` : ""}`);
      const signedIn = await community.badgePageSignedIn();
      deps.out(`Website:  ${signedIn ? "badge page: signed in" : "badge page: NOT signed in"}`);
      return signedIn ? 0 : 1;
    });
  } catch (error) {
    if (error instanceof SessionRejectedError) {
      deps.out(`Steam:    ${error.message}`);
      return 1;
    }
    throw error;
  }
}

export function describeExpiry(expiry: Date | null, now: Date): string {
  if (!expiry) return "saved (expiry unknown)";
  const days = Math.floor((expiry.getTime() - now.getTime()) / DAY_MS);
  const date = expiry.toISOString().slice(0, 10);
  if (days < 0) return `expired on ${date}`;
  return `saved, expires ${date} (in ${days} day${days === 1 ? "" : "s"})`;
}
