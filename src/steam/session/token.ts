/** Reads the expiry time from a Steam JWT without checking its signature. */
export function tokenExpiry(token: string): Date | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof json.exp === "number" ? new Date(json.exp * 1000) : null;
  } catch {
    return null;
  }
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
