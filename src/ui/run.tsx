import { render } from "ink";
import type { Deps } from "../commands/deps.ts";
import { App } from "./App.tsx";
import { AppModel } from "./app-model.ts";

/** Opens the interactive interface and resolves when the user quits. */
export async function runInterface(deps: Deps): Promise<number> {
  const model = await AppModel.create(deps);
  const instance = render(<App model={model} />, { exitOnCtrlC: false });
  model.log("Idle Master. Type /help for commands.", "dim");
  void model.start();
  await instance.waitUntilExit();
  return 0;
}
