import { realDeps } from "../../src/commands/deps.ts";

const d = realDeps();
console.log("deps called", d.paths.config);
process.exit(0);
