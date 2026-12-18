import { parseAppId } from "../config/settings.ts";
import { type KnownGame, searchKey } from "../idle/known-games.ts";
import type { AppState } from "./app-model.ts";

export type ListName = "blacklist" | "whitelist";

export interface PickerItem {
  appId: number;
  name: string;
  hoursPlayed: number | null;
  cardsRemaining: number | null;
  /** Why it can't be toggled, such as "private". */
  locked?: string;
}

export interface PickerState {
  list: ListName;
  items: PickerItem[];
  chosen: ReadonlySet<number>;
  filter: string;
  /** Index into the visible items. */
  cursor: number;
}

export interface PickerKey {
  upArrow?: boolean;
  downArrow?: boolean;
  pageUp?: boolean;
  pageDown?: boolean;
  return?: boolean;
  escape?: boolean;
  backspace?: boolean;
  delete?: boolean;
  ctrl?: boolean;
  meta?: boolean;
}

export type PickerOutcome = PickerState | { save: number[] } | "cancel";

/**
 * Every game with cards from earlier scans plus whatever is on the list already. The
 * games on the list come first. In the blacklist, private games that Steam already
 * skips are shown locked.
 */
export function openPicker(list: ListName, state: AppState): PickerState {
  const onList = state.settings[list];
  const chosen = new Set(onList);
  const known = new Map<number, KnownGame>(state.knownGames.map((g) => [g.appId, g]));
  for (const game of state.lastScan ?? []) known.set(game.appId, game);
  for (const game of state.skipped) known.set(game.appId, game);
  const locked =
    list === "blacklist" && state.settings.skipPrivateGames
      ? new Set(state.skipped.filter((g) => g.reason === "private").map((g) => g.appId))
      : new Set<number>();

  const toItem = (appId: number): PickerItem => {
    const game = known.get(appId);
    const item: PickerItem = {
      appId,
      name: game?.name ?? `App ${appId}`,
      hoursPlayed: game?.hoursPlayed ?? null,
      cardsRemaining: game?.cardsRemaining ?? null,
    };
    if (locked.has(appId) && !chosen.has(appId)) item.locked = "private";
    return item;
  };
  const byName = (a: PickerItem, b: PickerItem) => a.name.localeCompare(b.name);
  const listed = onList.map(toItem).sort(byName);
  const others = [...known.keys()]
    .filter((id) => !chosen.has(id))
    .map(toItem)
    .sort(byName);
  return { list, items: [...listed, ...others], chosen, filter: "", cursor: 0 };
}

/**
 * The items the filter lets through. A filter that is an app ID nobody listed offers
 * that app ID as a new item, so the whitelist can take apps the badge scan doesn't show.
 */
export function visibleItems(picker: PickerState): PickerItem[] {
  const key = searchKey(picker.filter);
  if (key === "") return picker.items;
  const id = parseAppId(picker.filter.trim());
  const matches = picker.items.filter(
    (item) => searchKey(item.name).includes(key) || String(item.appId) === picker.filter.trim(),
  );
  if (id !== null && !picker.items.some((item) => item.appId === id)) {
    return [{ appId: id, name: `App ${id}`, hoursPlayed: null, cardsRemaining: null }, ...matches];
  }
  return matches;
}

/** One key press. Space toggles, Enter saves, Esc cancels, anything printable filters. */
export function pickerKey(
  picker: PickerState,
  char: string,
  key: PickerKey,
  pageSize: number,
): PickerOutcome {
  const visible = visibleItems(picker);
  const move = (by: number): PickerState => ({
    ...picker,
    cursor: Math.max(0, Math.min(visible.length - 1, picker.cursor + by)),
  });
  if (key.escape) return "cancel";
  if (key.return) return { save: chosenInOrder(picker) };
  if (key.upArrow) return move(-1);
  if (key.downArrow) return move(1);
  if (key.pageUp) return move(-pageSize);
  if (key.pageDown) return move(pageSize);
  if (key.backspace || key.delete) {
    return { ...picker, filter: picker.filter.slice(0, -1), cursor: 0 };
  }
  if (char === " ") return toggle(picker, visible[picker.cursor]);
  if (char && !key.ctrl && !key.meta) {
    return { ...picker, filter: picker.filter + char, cursor: 0 };
  }
  return picker;
}

function toggle(picker: PickerState, item: PickerItem | undefined): PickerState {
  if (!item || item.locked) return picker;
  const chosen = new Set(picker.chosen);
  if (chosen.has(item.appId)) chosen.delete(item.appId);
  else chosen.add(item.appId);
  const items = picker.items.some((i) => i.appId === item.appId)
    ? picker.items
    : [item, ...picker.items];
  return { ...picker, items, chosen };
}

/** The chosen app IDs, in the order the items are shown. */
function chosenInOrder(picker: PickerState): number[] {
  return picker.items.filter((item) => picker.chosen.has(item.appId)).map((item) => item.appId);
}
