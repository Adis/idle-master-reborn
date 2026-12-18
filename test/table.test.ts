import { expect, test } from "bun:test";
import { renderTable } from "../src/terminal/table.ts";

test("aligns columns and cuts long values", () => {
  const lines = renderTable(
    [
      { header: "Game", maxWidth: 8 },
      { header: "Drops", align: "right" },
    ],
    [
      ["Portal", "4"],
      ["A very long name", "12"],
    ],
  );
  expect(lines).toEqual([
    "Game      Drops",
    "────────  ─────",
    "Portal        4",
    "A very …     12",
  ]);
});
