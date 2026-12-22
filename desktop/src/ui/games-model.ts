import type { ServeState } from "../../../src/serve/protocol.ts";
import type { BadgeGame } from "../../../src/steam/community/badges.ts";

export type GameStatus =
  | "idling"
  | "next"
  | "done"
  | "private"
  | "blacklisted"
  /** Seen in an earlier run, but no scan has run since the app opened. */
  | "unscanned";

export interface GameRow extends BadgeGame {
  status: GameStatus;
  /** Position in the last scan, which is the order idling goes in. */
  order: number;
}

export type Filter = "all" | "active" | "done" | "skipped";
export type SortBy = "order" | "name" | "cards" | "hours";

export const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "done", label: "Done" },
  { id: "skipped", label: "Skipped" },
];

export const SORTS: { id: SortBy; label: string }[] = [
  { id: "order", label: "Idle order" },
  { id: "name", label: "Name" },
  { id: "cards", label: "Most cards left" },
  { id: "hours", label: "Most hours" },
];

/** Every game the core knows, with what is happening to it now. */
export function gameRows(state: ServeState): GameRow[] {
  const rows = new Map<number, GameRow>();
  const idling = new Set(state.idling?.games.map((g) => g.appId) ?? []);
  const blacklist = new Set(state.settings.blacklist);
  const scan = state.lastScan;
  const after = scan?.length ?? 0;

  for (const game of state.knownGames) {
    let status: GameStatus = scan === null ? "unscanned" : "done";
    if (blacklist.has(game.appId)) status = "blacklisted";
    rows.set(game.appId, { ...game, status, order: Number.MAX_SAFE_INTEGER });
  }
  state.skipped.forEach((game, i) => {
    rows.set(game.appId, { ...game, status: game.reason, order: after + i });
  });
  scan?.forEach((game, order) => {
    const status: GameStatus = idling.has(game.appId)
      ? "idling"
      : game.cardsRemaining > 0
        ? "next"
        : "done";
    rows.set(game.appId, { ...game, status, order });
  });
  for (const game of state.idling?.games ?? []) {
    const row = rows.get(game.appId);
    rows.set(game.appId, { ...(row ?? { order: -1 }), ...game, status: "idling" });
  }
  return [...rows.values()];
}

export function matchesFilter(row: GameRow, filter: Filter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "active":
      return row.status === "idling" || row.status === "next";
    case "done":
      return row.status === "done";
    case "skipped":
      return row.status === "private" || row.status === "blacklisted";
  }
}

export function sortRows(rows: GameRow[], by: SortBy): GameRow[] {
  const byName = (a: GameRow, b: GameRow) => a.name.localeCompare(b.name);
  const compare: Record<SortBy, (a: GameRow, b: GameRow) => number> = {
    order: (a, b) => a.order - b.order || byName(a, b),
    name: byName,
    cards: (a, b) => b.cardsRemaining - a.cardsRemaining || byName(a, b),
    hours: (a, b) => b.hoursPlayed - a.hoursPlayed || byName(a, b),
  };
  return [...rows].sort(compare[by]);
}

/** Case- and accent-blind search on the name or app ID. */
export function matchesSearch(row: GameRow, query: string): boolean {
  const fold = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
  const q = fold(query.trim());
  return q === "" || fold(row.name).includes(q) || String(row.appId) === q;
}

export const STATUS_LABEL: Record<GameStatus, string> = {
  idling: "Idling",
  next: "Up next",
  done: "Done",
  private: "Skipped: private",
  blacklisted: "Blacklisted",
  unscanned: "Not scanned yet",
};

export const STATUS_PILL: Record<GameStatus, string> = {
  idling: "pill pill-good",
  next: "pill pill-blue",
  done: "pill",
  private: "pill pill-warn",
  blacklisted: "pill pill-bad",
  unscanned: "pill",
};
