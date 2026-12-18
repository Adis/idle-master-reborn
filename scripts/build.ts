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
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BunPlugin } from "bun";

interface Patch {
  /** Matches the dependency file to patch. */
  file: RegExp;
  /** The exact code to replace. */
  find: string;
  /** Builds the replacement from the file's directory. */
  replace: (dir: string) => string;
}

const PATCHES: Patch[] = [
  {
    // Steam's public key, read on load and needed to encrypt the connection.
    file: /@doctormckay[\\/]steam-crypto[\\/]index\.js$/,
    find: "require('fs').readFileSync(__dirname + '/system.pem')",
    replace: (dir) =>
      `Buffer.from(${JSON.stringify(readFileSync(join(dir, "system.pem"), "utf8"))})`,
  },
  {
    // steam-user picks lzma-native (a native addon) or the pure JS lzma at runtime, by
    // a module name in a variable, so the bundler includes neither. Pin the JS one.
    file: /steam-user[\\/]components[\\/]cdn_compression\.js$/,
    find: "requireWithFallback('lzma-native', 'lzma')",
    replace: () => "require('lzma')",
  },
  {
    // A require through a computed path, which the bundler cannot follow.
    file: /[\\/]node_modules[\\/]lzma[\\/]index\.js$/,
    find: 'require(require("path").join(__dirname, "src" ,"lzma_worker.js"))',
    replace: () => 'require("./src/lzma_worker.js")',
  },
  {
    // Ink loads React devtools when DEV=true and the package is installed. The bundler
    // still tries to resolve it and fails; the binary never needs it.
    file: /[\\/]ink[\\/]build[\\/]reconciler\.js$/,
    find: "await import('./devtools.js');",
    replace: () => "",
  },
];

const inlineRuntimeFiles: BunPlugin = {
  name: "inline-runtime-files",
  setup(build) {
    for (const patch of PATCHES) {
      build.onLoad({ filter: patch.file }, async ({ path }) => {
        const source = await Bun.file(path).text();
        if (!source.includes(patch.find)) {
          throw new Error(`build patch no longer matches ${path}; update scripts/build.ts`);
        }
        return { contents: source.replace(patch.find, patch.replace(dirname(path))), loader: "js" };
      });
    }
  },
};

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
  entrypoints: ["src/main.ts"],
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
