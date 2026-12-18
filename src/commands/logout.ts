import { deleteSession } from "../steam/session/store.ts";
import { deviceName } from "../steam/session/token.ts";
import type { Deps } from "./deps.ts";

export async function logoutCommand(deps: Deps): Promise<number> {
  const deleted = await deleteSession(deps.paths.config);
  if (!deleted) {
    deps.out("Not signed in. Nothing to do.");
    return 0;
  }
  deps.out("Signed out. The saved session was deleted.");
  deps.out(
    `To also revoke it at Steam, remove "${deviceName(deps.hostname)}" under Authorized devices in your Steam account settings.`,
  );
  return 0;
}
