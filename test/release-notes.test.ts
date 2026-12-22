import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { downloads, releaseNotes } from "../scripts/release-notes.ts";

const changelog = `# Changelog

## [1.1.0] - 2027-01-02

- New thing.

## [1.0.0] - 2026-12-18

First release.
`;

describe("release notes", () => {
  test("takes one version's section", () => {
    expect(releaseNotes(changelog, "1.1.0")).toBe("- New thing.");
    expect(releaseNotes(changelog, "1.0.0")).toBe("First release.");
    expect(releaseNotes(changelog, "2.0.0")).toBeNull();
  });

  test("the changelog has a section for the current version", () => {
    const real = readFileSync(join(import.meta.dir, "..", "CHANGELOG.md"), "utf8");
    expect(releaseNotes(real, pkg.version)).not.toBeNull();
  });

  test("downloads keep the terminal-only files apart from the desktop app", () => {
    const text = downloads("1.1.0");
    const [terminal, desktop] = text.split("**Desktop app.**");
    expect(terminal).toContain("idle-master-1.1.0-linux-x64");
    expect(terminal).toContain("idle-master-1.1.0-linux-arm64");
    expect(terminal).toContain("idle-master-1.1.0-windows-x64.exe");
    expect(terminal).not.toContain("idle-master-desktop");
    expect(desktop).toContain("idle-master-desktop-1.1.0-windows-x64-setup.exe");
    expect(desktop).toContain("idle-master-desktop-1.1.0-linux-x64.deb");
    expect(desktop).toContain("idle-master-desktop-1.1.0-linux-x64.AppImage");
    expect(text).toContain(
      "https://github.com/Adis/idle-master-reborn/releases/download/v1.1.0/idle-master-1.1.0-linux-x64",
    );
  });
});
