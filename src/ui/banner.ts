/** Shown at the top of the log when the interface opens. */
export function banner(version: string): string[] {
  return [
    String.raw` ___    _ _       __  __         _           `,
    String.raw`|_ _|__| | |___  |  \/  |__ _ __| |_ ___ _ _ `,
    String.raw` | |/ _' | / -_) | |\/| / _' (_-<  _/ -_) '_|`,
    String.raw`|___\__,_|_\___| |_|  |_\__,_/__/\__\___|_|  `,
    `            Reborn ${version} · cards drop while you're away`,
    "",
  ];
}
