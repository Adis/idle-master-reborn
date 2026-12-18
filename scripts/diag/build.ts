import { plugins } from "../build-plugins.ts";

// Temporary: builds small Windows binaries to find what makes the real one hang.
const names = [
  "main-flag",
  "qrcode",
  "prompter",
  "deps",
  "deps-call",
  "ink",
  "warnings",
  "cli-import",
  "cli-run",
  "../../src/cli",
];
for (const name of names) {
  for (const minify of [false]) {
    const r = await Bun.build({
      entrypoints: [`scripts/diag/${name}.ts`],
      minify,
      plugins,
      compile: {
        target: "bun-windows-x64",
        outfile: `dist/diag/${name.replace("../../src/", "")}${minify ? "-min" : ""}.exe`,
      },
    });
    console.log(name, minify, r.success);
  }
}
