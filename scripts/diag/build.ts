import { plugins } from "../build-plugins.ts";

// Temporary: builds small Windows binaries to find what makes the real one hang.
const names = ["hello", "exit", "cheerio", "steam-session", "steam-user", "../../src/cli"];
for (const name of names) {
  for (const minify of [false, true]) {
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
