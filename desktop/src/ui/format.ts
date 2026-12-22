/** "2 h 14 m", "14 m", "40 s". */
export function duration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} m` : `${hours} h`;
  if (totalMinutes > 0) return `${totalMinutes} m`;
  return `${Math.max(0, Math.floor(ms / 1000))} s`;
}

/** A countdown such as "4:12" or "1:02:05". */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function hours(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} h`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Steam's header image for a game. Missing for some games; callers handle the error. */
export function headerImage(appId: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;
}

export function storePage(appId: number): string {
  return `https://store.steampowered.com/app/${appId}/`;
}

/** Log lines start with "[hh:mm:ss] "; the Activity panel shows the time apart. */
export function splitStamp(text: string): { time: string | null; message: string } {
  const match = /^\[(\d\d:\d\d):\d\d\] (.*)$/s.exec(text);
  return match
    ? { time: match[1] ?? null, message: match[2] ?? "" }
    : { time: null, message: text };
}
