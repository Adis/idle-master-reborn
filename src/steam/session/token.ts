interface Claims {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
}

/** Reads a JWT's claims without checking its signature. */
function claims(token: string): Claims | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof json === "object" && json !== null ? (json as Claims) : null;
  } catch {
    return null;
  }
}

/** Reads the expiry time from a Steam JWT without checking its signature. */
export function tokenExpiry(token: string): Date | null {
  const exp = claims(token)?.exp;
  return typeof exp === "number" ? new Date(exp * 1000) : null;
}

/**
 * True when the token is a Steam refresh token valid for the Steam client, the only kind
 * steam-user accepts. steam-user rejects other tokens in a way callers cannot catch.
 */
export function isClientRefreshToken(token: string): boolean {
  const c = claims(token);
  return c?.iss === "steam" && Array.isArray(c.aud) && c.aud.includes("client");
}

/** Shown in Steam's list of authorized devices. */
export function deviceName(hostname: string): string {
  return `Idle Master on ${hostname}`;
}

/** Replaces anything that looks like a token or cookie value, for safe logging. */
export function redact(text: string): string {
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/(steamLoginSecure|sessionid|steamRefresh_steam)=[^;\s]+/gi, "$1=[redacted]");
}
