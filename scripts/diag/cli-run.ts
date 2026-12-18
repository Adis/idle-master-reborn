import { run } from "../../src/cli.ts";

console.log("cli imported");
const r = await run(["--version"]);
console.log("ran", r.stdout);
process.exit(0);
