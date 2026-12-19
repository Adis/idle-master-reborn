import type { render } from "ink-testing-library";

/** Sets the fake terminal's size and tells Ink it changed. */
export function resize(ui: ReturnType<typeof render>, columns: number, rows: number): void {
  Object.defineProperty(ui.stdout, "columns", { value: columns, configurable: true });
  Object.defineProperty(ui.stdout, "rows", { value: rows, configurable: true });
  ui.stdout.emit("resize");
}
