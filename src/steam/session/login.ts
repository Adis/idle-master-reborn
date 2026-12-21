import type { EventEmitter } from "node:events";
import { EAuthSessionGuardType, EAuthTokenPlatformType, LoginSession } from "steam-session";

/** The fields of steam-session's start response that the sign-in reads. */
export interface StartResponse {
  actionRequired: boolean;
  validActions?: { type: EAuthSessionGuardType; detail?: string }[];
  qrChallengeUrl?: string;
}

/** What a sign-in returns. The refresh token is what gets saved. */
export interface LoginResult {
  accountName: string;
  steamId: string;
  refreshToken: string;
}

/** How the sign-in talks to the person. The terminal implements it; tests fake it. */
export interface LoginPrompter {
  info(message: string): void;
  showQr(url: string): void;
  /** The QR code was scanned; the sign-in waits for approval in the app. */
  scanned?(): void;
  ask(question: string, options?: { hidden?: boolean; signal?: AbortSignal }): Promise<string>;
}

/** The part of steam-session's LoginSession that the sign-in uses. */
export interface AuthSession extends Pick<EventEmitter, "once" | "removeAllListeners"> {
  loginTimeout: number;
  readonly accountName: string;
  readonly refreshToken: string;
  readonly steamID: { getSteamID64(): string };
  startWithQR(): Promise<StartResponse>;
  startWithCredentials(details: { accountName: string; password: string }): Promise<StartResponse>;
  submitSteamGuardCode(code: string): Promise<void>;
  cancelLoginAttempt(): boolean;
}

export type AuthSessionFactory = (deviceName: string) => AuthSession;

export const LOGIN_TIMEOUT_MS = 3 * 60 * 1000;

export const createAuthSession: AuthSessionFactory = (deviceName) =>
  new LoginSession(EAuthTokenPlatformType.SteamClient, {
    machineId: true,
    machineFriendlyName: deviceName,
  }) as unknown as AuthSession;

export class LoginError extends Error {
  override name = "LoginError";
}

/** Signs in by QR code, approved in the Steam mobile app. */
export async function loginWithQr(
  prompter: LoginPrompter,
  session: AuthSession,
): Promise<LoginResult> {
  session.loginTimeout = LOGIN_TIMEOUT_MS;
  const done = waitForAuthentication(session);
  session.once("remoteInteraction", () => {
    prompter.scanned?.();
    prompter.info("QR code scanned. Approve the sign-in in the Steam mobile app.");
  });
  const start = await session.startWithQR();
  if (!start.qrChallengeUrl) throw new LoginError("Steam did not return a QR code.");
  prompter.showQr(start.qrChallengeUrl);
  prompter.info("Scan this QR code with the Steam mobile app (Steam Guard, then the QR icon).");
  await done;
  return resultOf(session);
}

/** Signs in with account name and password, then Steam Guard if the account asks for it. */
export async function loginWithPassword(
  prompter: LoginPrompter,
  session: AuthSession,
): Promise<LoginResult> {
  const accountName = (await prompter.ask("Steam account name: ")).trim();
  const password = await prompter.ask("Password: ", { hidden: true });
  if (!accountName || !password) throw new LoginError("Account name and password are required.");

  session.loginTimeout = LOGIN_TIMEOUT_MS;
  const done = waitForAuthentication(session);
  const start = await session.startWithCredentials({ accountName, password });

  if (start.actionRequired) {
    const types = new Set((start.validActions ?? []).map((a) => a.type));
    const canConfirm = types.has(EAuthSessionGuardType.DeviceConfirmation);
    const codeType = types.has(EAuthSessionGuardType.DeviceCode)
      ? "the code from the Steam mobile app"
      : types.has(EAuthSessionGuardType.EmailCode)
        ? "the code Steam emailed you"
        : null;

    if (types.has(EAuthSessionGuardType.EmailConfirmation)) {
      prompter.info("Open the link in the email Steam sent you to approve this sign-in.");
    }
    if (codeType) {
      await askForCode(prompter, session, done, codeType, canConfirm);
    } else if (canConfirm) {
      prompter.info("Approve the sign-in in the Steam mobile app.");
    }
  }

  await done;
  return resultOf(session);
}

/** Asks for a Steam Guard code until one works or the sign-in is approved another way. */
async function askForCode(
  prompter: LoginPrompter,
  session: AuthSession,
  done: Promise<void>,
  codeType: string,
  canConfirm: boolean,
): Promise<void> {
  const controller = new AbortController();
  let finished = false;
  done.then(
    () => {
      finished = true;
      controller.abort();
    },
    () => {
      finished = true;
      controller.abort();
    },
  );

  const question = canConfirm
    ? `Enter ${codeType}, or approve in the app and wait: `
    : `Enter ${codeType}: `;

  while (!finished) {
    let code: string;
    try {
      code = (await prompter.ask(question, { signal: controller.signal })).trim();
    } catch (error) {
      if (finished) return;
      throw error;
    }
    if (!code) continue;
    try {
      await session.submitSteamGuardCode(code);
      return;
    } catch {
      prompter.info("Steam did not accept that code. Try again.");
    }
  }
}

function waitForAuthentication(session: AuthSession): Promise<void> {
  return new Promise((resolve, reject) => {
    session.once("authenticated", () => resolve());
    session.once("timeout", () =>
      reject(new LoginError("The sign-in timed out. Run login again.")),
    );
    session.once("error", (error: unknown) =>
      reject(new LoginError(`Steam refused the sign-in: ${messageOf(error)}`)),
    );
  });
}

function resultOf(session: AuthSession): LoginResult {
  session.removeAllListeners();
  return {
    accountName: session.accountName,
    steamId: session.steamID.getSteamID64(),
    refreshToken: session.refreshToken,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
