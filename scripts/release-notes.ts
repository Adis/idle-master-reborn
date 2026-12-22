/**
 * Prints the GitHub release notes for one version: which file to download, then the
 * CHANGELOG.md section.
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

const REPO = "https://github.com/Adis/idle-master-reborn";

/**
 * The downloads, split into the terminal interface alone and the desktop app, which
 * also carries the terminal command. The names match what the release workflow uploads.
 */
export function downloads(version: string): string {
  const link = (file: string) => `[\`${file}\`](${REPO}/releases/download/v${version}/${file})`;
  return [
    "## Downloads",
    "",
    "**Terminal only.** One file, nothing to install. For servers, SSH, or if you just prefer the terminal.",
    "",
    "| System | File |",
    "| --- | --- |",
    `| Linux x64 | ${link(`idle-master-${version}-linux-x64`)} |`,
    `| Linux arm64 (Raspberry Pi 4/5) | ${link(`idle-master-${version}-linux-arm64`)} |`,
    `| Windows x64 | ${link(`idle-master-${version}-windows-x64.exe`)} |`,
    "",
    "**Desktop app.** A window and a tray icon. The `.deb` also installs the `idle-master` terminal command.",
    "",
    "| System | File |",
    "| --- | --- |",
    `| Windows x64 (installer) | ${link(`idle-master-desktop-${version}-windows-x64-setup.exe`)} |`,
    `| Debian, Ubuntu | ${link(`idle-master-desktop-${version}-linux-x64.deb`)} |`,
    `| Other Linux x64 | ${link(`idle-master-desktop-${version}-linux-x64.AppImage`)} |`,
    "",
    "Both use the same sign-in, settings, lists and statistics. None of the files are code-signed, so Windows SmartScreen may warn on first run. `SHA256SUMS` has a checksum for every file; see the README for installing and checking.",
  ].join("\n");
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
  console.log(`${downloads(version)}\n\n## What's new\n\n${notes}`);
}
