const ART = [
  " ___    _ _       __  __         _           ",
  String.raw`|_ _|__| | |___  |  \/  |__ _ __| |_ ___ _ _ `,
  String.raw` | |/ _' | / -_) | |\/| / _' (_-<  _/ -_) '_|`,
  String.raw`|___\__,_|_\___| |_|  |_\__,_/__/\__\___|_|  `,
];

/** Columns the banner needs. Narrower windows get the one-line title. */
export const BANNER_WIDTH = Math.max(...ART.map((line) => line.length));

/** Rows the window needs before the banner shows, so the log keeps about 10 lines. */
export const BANNER_MIN_ROWS = 24;

/** The art and a tagline under it, right-aligned to the art. */
export function banner(version: string): string[] {
  const tagline = `Reborn ${version} · cards drop while you're away`;
  return [...ART, tagline.padStart(BANNER_WIDTH)];
}

/** Whether the banner fits a window of this size. */
export function bannerFits(columns: number, rows: number): boolean {
  return columns >= BANNER_WIDTH && rows >= BANNER_MIN_ROWS;
}
