/**
 * Builds the single-file `idle-master` binary.
 *
 * Usage: bun scripts/build.ts [target]   (target: linux-x64, linux-arm64, windows-x64; default: this machine)
 *
 * A compiled binary has no node_modules next to it, so dependencies that read their own
 * files at runtime through `__dirname` would crash. The plugin below inlines those files
 * at build time. If a dependency update changes the code it patches, the build fails
 * instead of producing a binary that crashes on start.
 */
import { inlineRuntimeFiles } from "./build-plugins.ts";

const TARGETS = {
  "linux-x64": { compile: "bun-linux-x64", outfile: "dist/idle-master-linux-x64" },
  "linux-arm64": { compile: "bun-linux-arm64", outfile: "dist/idle-master-linux-arm64" },
  "windows-x64": { compile: "bun-windows-x64", outfile: "dist/idle-master-windows-x64.exe" },
} as const;

const name = process.argv[2];
const target = name === undefined ? undefined : TARGETS[name as keyof typeof TARGETS];
if (name !== undefined && !target) {
  console.error(`Unknown target '${name}'. Use one of: ${Object.keys(TARGETS).join(", ")}`);
  process.exit(2);
}

const result = await Bun.build({
  entrypoints: ["src/cli.ts"],
  minify: true,
  plugins: [inlineRuntimeFiles],
  compile: {
    ...(target ? { target: target.compile } : {}),
    outfile: target?.outfile ?? "dist/idle-master",
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
for (const output of result.outputs) console.log(`built ${output.path}`);
