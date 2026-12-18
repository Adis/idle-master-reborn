export interface Column {
  header: string;
  align?: "left" | "right";
  /** Longer values are cut with an ellipsis. */
  maxWidth?: number;
}

/** Renders rows as a plain text table with a header and a separator line. */
export function renderTable(columns: Column[], rows: string[][]): string[] {
  const cells = rows.map((row) => columns.map((column, i) => fit(row[i] ?? "", column.maxWidth)));
  const widths = columns.map((column, i) =>
    Math.max(column.header.length, ...cells.map((row) => row[i]?.length ?? 0)),
  );
  const line = (values: string[]) =>
    columns
      .map((column, i) => {
        const value = values[i] ?? "";
        const width = widths[i] ?? 0;
        return column.align === "right" ? value.padStart(width) : value.padEnd(width);
      })
      .join("  ")
      .trimEnd();
  return [
    line(columns.map((c) => c.header)),
    line(widths.map((w) => "─".repeat(w))),
    ...cells.map(line),
  ];
}

function fit(value: string, maxWidth: number | undefined): string {
  if (maxWidth === undefined || value.length <= maxWidth) return value;
  return `${value.slice(0, maxWidth - 1)}…`;
}
