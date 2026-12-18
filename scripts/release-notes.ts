/**
 * Prints the CHANGELOG.md section for one version, for the GitHub release notes.
 *
 * Usage: bun scripts/release-notes.ts <version>
 */
import { readFileSync } from "node:fs";

/** The text under `## [version]` up to the next `## ` heading, or null if missing. */
export function releaseNotes(changelog: string, version: string): string | null {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start === -1) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const body = lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join("\n")
    .trim();
  return body === "" ? null : body;
}

if (import.meta.main) {
  const version = process.argv[2]?.replace(/^v/, "");
  if (!version) {
    console.error("Usage: bun scripts/release-notes.ts <version>");
    process.exit(2);
  }
  const notes = releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version);
  if (notes === null) {
    console.error(`CHANGELOG.md has no section "## [${version}]".`);
    process.exit(1);
  }
  console.log(notes);
}
