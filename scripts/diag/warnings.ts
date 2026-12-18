import { hideDependencyWarnings } from "../../src/terminal/warnings.ts";

hideDependencyWarnings();
console.log("warnings hidden");
process.exit(0);
