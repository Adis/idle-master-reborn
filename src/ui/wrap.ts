import wrapAnsi from "wrap-ansi";

/** Text broken into rows of at most `width` columns, the way Ink wraps a <Text>. */
export function wrapRows(text: string, width: number): string[] {
  return wrapAnsi(text, Math.max(1, width), { hard: true, trim: false }).split("\n");
}

/** How many rows a <Text> with this text takes in `width` columns. */
export function rowCount(text: string, width: number): number {
  return text.split("\n").reduce((sum, line) => sum + wrapRows(line, width).length, 0);
}

/**
 * Text broken into rows for drawing row by row: every row after the first starts without
 * spaces and is indented by `indent`, so a wrapped line reads as one.
 */
export function wrapHanging(text: string, width: number, indent = 2): string[] {
  const [first = "", ...rest] = wrapRows(text, width);
  if (rest.length === 0) return [first];
  // Too narrow to indent: only drop the spaces.
  const pad = width > indent + 4 ? " ".repeat(indent) : "";
  const remainder = rest.join("").trimStart();
  return [
    first.trimEnd(),
    ...wrapRows(remainder, width - pad.length).map((row) => pad + row.trim()),
  ];
}
