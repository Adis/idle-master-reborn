import { loginWithPassword, loginWithQr } from "../steam/session/login.ts";
import { loadSession, saveSession, sessionPath } from "../steam/session/store.ts";
import { deviceName } from "../steam/session/token.ts";
import type { Deps } from "./deps.ts";

export async function loginCommand(deps: Deps, options: { password: boolean }): Promise<number> {
  const existing = await loadSession(deps.paths.config).catch(() => null);
  if (existing) deps.out(`Replacing the saved session for ${existing.accountName}.`);

  const session = deps.createAuthSession(deviceName(deps.hostname));
  const result = options.password
    ? await loginWithPassword(deps.prompter, session)
    : await loginWithQr(deps.prompter, session);

  await saveSession(deps.paths.config, { ...result, savedAt: deps.now().toISOString() });
  deps.out(
    `Signed in as ${result.accountName}. Session saved to ${sessionPath(deps.paths.config)}.`,
  );
  deps.out("Run `idle-master whoami` to check the connection.");
  return 0;
}
