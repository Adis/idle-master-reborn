import { describe, expect, test } from "bun:test";
import { complete, suggestions } from "../../src/ui/commands.ts";

describe("completion", () => {
  test("lists commands matching what is typed", () => {
    expect(suggestions("/st")).toEqual(["/start", "/stats"]);
    expect(suggestions("/mode o")).toEqual(["/mode one-then-many"]);
    expect(suggestions("hello")).toEqual([]);
  });

  test("Tab completes a unique match with a space, or the common start", () => {
    expect(complete("/pa")).toBe("/pause ");
    expect(complete("/s")).toBe("/s");
    expect(complete("/st")).toBe("/sta");
    expect(complete("/mode f")).toBe("/mode fast ");
    expect(complete("/bl")).toBe("/blacklist ");
    expect(complete("/xyz")).toBe("/xyz");
  });
});

describe("running commands", () => {
  test("an ambiguous command names the choices", async () => {
    const { AppModel } = await import("../../src/ui/app-model.ts");
    const { runCommand } = await import("../../src/ui/commands.ts");
    const { testDeps } = await import("../helpers/fakes.ts");
    const model = await AppModel.create(await testDeps());
    await runCommand(model, "/sta");
    expect(model.getState().log.at(-1)?.text).toMatch(/\/sta could be \/start or \/stats\./);
    await runCommand(model, "/max 40");
    expect(model.getState().log.at(-1)?.text).toMatch(/from 1 to 32/);
    await runCommand(model, "/whitelist add 440");
    expect(model.getState().settings.whitelist).toEqual([440]);
    expect(await runCommand(model, "/quit")).toBe("quit");
  });
});
