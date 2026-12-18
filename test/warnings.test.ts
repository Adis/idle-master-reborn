import { expect, test } from "bun:test";
import { hideDependencyWarnings } from "../src/terminal/warnings.ts";

function fakeProcess() {
  const shown: unknown[] = [];
  const target = {
    emitWarning: ((warning: unknown) => {
      shown.push(warning);
    }) as typeof process.emitWarning,
  };
  hideDependencyWarnings(target);
  return { target, shown };
}

test("hides the url.parse deprecation in every calling style", () => {
  const { target, shown } = fakeProcess();
  target.emitWarning("url.parse is deprecated", "DeprecationWarning", "DEP0169");
  target.emitWarning("url.parse is deprecated", { type: "DeprecationWarning", code: "DEP0169" });
  target.emitWarning(Object.assign(new Error("url.parse"), { code: "DEP0169" }));
  expect(shown).toEqual([]);
});

test("keeps other warnings", () => {
  const { target, shown } = fakeProcess();
  target.emitWarning("Buffer() is deprecated", "DeprecationWarning", "DEP0005");
  target.emitWarning("something else");
  expect(shown).toEqual(["Buffer() is deprecated", "something else"]);
});
