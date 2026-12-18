/** Tells Steam which games are being played. */
export interface IdleBackend {
  /** Replaces the games being played. An empty list stops idling. */
  setGames(appIds: number[]): void;
  /** True while Steam won't count our games, such as while you play on another device. */
  isBlocked(): boolean;
  /** Resolves once Steam counts our games again. */
  waitUntilFree(signal: AbortSignal): Promise<void>;
}
