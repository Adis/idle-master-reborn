import { describe, expect, test } from "bun:test";
import { rowCount, wrapHanging, wrapRows } from "../../src/ui/wrap.ts";

describe("wrapping", () => {
  test("short lines stay as they are, leading spaces included", () => {
    expect(wrapHanging("  a table row", 40)).toEqual(["  a table row"]);
  });

  test("long lines break at spaces and indent the rows after the first", () => {
    const rows = wrapHanging("Idling 3 games together: Cataclismo, Chants of Sennaar, Dota 2.", 30);
    expect(rows).toEqual([
      "Idling 3 games together:",
      "  Cataclismo, Chants of",
      "  Sennaar, Dota 2.",
    ]);
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(30);
  });

  test("words longer than the width are cut across rows, nothing is lost", () => {
    const rows = wrapHanging("x".repeat(25), 10, 0);
    expect(rows.join("")).toBe("x".repeat(25));
    expect(rows).toHaveLength(3);
  });

  test("no indent when the window is too narrow for one", () => {
    expect(wrapHanging("aaa bbb ccc", 5)).toEqual(["aaa", "bbb", "ccc"]);
  });

  test("rowCount matches how Ink wraps a Text", () => {
    expect(rowCount("one two three", 7)).toBe(wrapRows("one two three", 7).length);
    expect(rowCount("a\nb", 10)).toBe(2);
  });
});
