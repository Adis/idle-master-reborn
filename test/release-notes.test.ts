import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { releaseNotes } from "../scripts/release-notes.ts";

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
});
