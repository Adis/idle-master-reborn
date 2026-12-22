/**
 * Builds the core (`idle-master`) for the desktop app to carry, at the name Tauri expects:
 * src-tauri/binaries/idle-master-<target triple>[.exe].
 *
 * Usage: bun scripts/sidecar.ts [target triple]   (default: Tauri's target, else this machine)
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const TARGETS: Record<string, { core: string; file: string }> = {
  "x86_64-unknown-linux-gnu": { core: "linux-x64", file: "idle-master-linux-x64" },
  "aarch64-unknown-linux-gnu": { core: "linux-arm64", file: "idle-master-linux-arm64" },
  "x86_64-pc-windows-msvc": { core: "windows-x64", file: "idle-master-windows-x64.exe" },
};

const repo = join(import.meta.dir, "..", "..");
const triple = process.argv[2] ?? process.env.TAURI_ENV_TARGET_TRIPLE ?? hostTriple();
const target = TARGETS[triple];
if (!target) {
  console.error(`No core build for ${triple}. Known: ${Object.keys(TARGETS).join(", ")}`);
  process.exit(2);
}

const build = Bun.spawnSync(["bun", "scripts/build.ts", target.core], {
  cwd: repo,
  stdio: ["inherit", "inherit", "inherit"],
});
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);

const binaries = join(import.meta.dir, "..", "src-tauri", "binaries");
mkdirSync(binaries, { recursive: true });
const out = join(binaries, `idle-master-${triple}${triple.includes("windows") ? ".exe" : ""}`);
copyFileSync(join(repo, "dist", target.file), out);
console.log(`sidecar ${out}`);

function hostTriple(): string {
  const info = Bun.spawnSync(["rustc", "-vV"]).stdout.toString();
  const host = /^host: (.+)$/m.exec(info)?.[1];
  if (!host) throw new Error("Could not tell this machine's target; pass it as an argument.");
  return host.trim();
}
