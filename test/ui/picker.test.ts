import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../../src/config/settings.ts";
import type { AppState } from "../../src/ui/app-model.ts";
import {
  openPicker,
  type PickerOutcome,
  type PickerState,
  pickerKey,
  visibleItems,
} from "../../src/ui/picker.ts";

const game = (appId: number, name: string, cardsRemaining = 1) => ({
  appId,
  name,
  cardsRemaining,
  hoursPlayed: 2,
});

function state(change: Partial<AppState> = {}): AppState {
  return {
    phase: "ready",
    signIn: null,
    account: null,
    settings: { ...DEFAULT_SETTINGS, blacklist: [10] },
    idling: null,
    lastScan: [game(570, "Dota 2")],
    skipped: [{ ...game(1145360, "Hades & Friends"), reason: "private" }],
    knownGames: [game(570, "Dota 2", 5), game(440, "Team Fortress 2", 0)],
    dropsLeft: null,
    run: { idledMs: 0, cardsDropped: 0, gamesFinished: 0 },
    allTime: null,
    log: [],
    verbose: false,
    ...change,
  };
}

/** Feeds keys; a string is typed character by character. */
function press(
  picker: PickerState,
  ...keys: Array<string | Record<string, boolean>>
): PickerOutcome {
  let current: PickerOutcome = picker;
  for (const k of keys) {
    for (const [char, key] of typeof k === "string"
      ? [...k].map((c) => [c, {}] as const)
      : [["", k] as const]) {
      if (typeof current !== "object" || "save" in current) return current;
      current = pickerKey(current, char, key, 5);
    }
  }
  return current;
}

const asPicker = (outcome: PickerOutcome) => {
  if (typeof outcome !== "object" || "save" in outcome) throw new Error("picker closed");
  return outcome;
};

test("lists the games on the list first, then every known game, with private ones locked", () => {
  const picker = openPicker("blacklist", state());
  expect(picker.items.map((i) => [i.name, i.locked ?? ""])).toEqual([
    ["App 10", ""],
    ["Dota 2", ""],
    ["Hades & Friends", "private"],
    ["Team Fortress 2", ""],
  ]);
  // The last scan's values win over older ones.
  expect(picker.items[1]?.cardsRemaining).toBe(1);
  expect([...picker.chosen]).toEqual([10]);
});

test("private games aren't locked in the whitelist or with skipping turned off", () => {
  expect(openPicker("whitelist", state()).items.some((i) => i.locked)).toBe(false);
  const off = state({ settings: { ...DEFAULT_SETTINGS, skipPrivateGames: false } });
  expect(openPicker("blacklist", off).items.some((i) => i.locked)).toBe(false);
});

test("Space toggles, locked rows stay put, Enter saves in shown order", () => {
  const picker = openPicker("blacklist", state());
  const down = { downArrow: true };
  expect(press(picker, " ", down, " ", down, " ", down, " ", { return: true })).toEqual({
    save: [570, 440],
  });
});

test("typing filters by name, ignoring case and punctuation; Backspace widens it", () => {
  const picker = asPicker(press(openPicker("blacklist", state()), "teamfort"));
  expect(visibleItems(picker).map((i) => i.appId)).toEqual([440]);
  expect(press(picker, " ", { return: true })).toEqual({ save: [10, 440] });
  const wider = asPicker(press(picker, ...Array(8).fill({ backspace: true })));
  expect(visibleItems(wider)).toHaveLength(4);
});

test("a typed app ID that isn't listed can be added", () => {
  const picker = asPicker(press(openPicker("whitelist", state()), "730"));
  expect(visibleItems(picker).map((i) => i.name)).toEqual(["App 730"]);
  const added = asPicker(press(picker, " "));
  expect([...added.chosen]).toEqual([730]);
  expect(press(added, { return: true })).toEqual({ save: [730] });
});

test("Esc cancels and the cursor stays inside the list", () => {
  const picker = openPicker("blacklist", state());
  expect(press(picker, { escape: true })).toBe("cancel");
  expect(asPicker(press(picker, { upArrow: true })).cursor).toBe(0);
  expect(asPicker(press(picker, { pageDown: true })).cursor).toBe(3);
});
