import { render } from "ink";
import { VERSION } from "../cli.ts";
import type { Deps } from "../commands/deps.ts";
import { logFilePath } from "../logging/log-file.ts";
import { describeTotals } from "../stats/stats.ts";
import { App } from "./App.tsx";
import { AppModel } from "./app-model.ts";
import { banner } from "./banner.ts";

/** Opens the interactive interface and resolves when the user quits. */
export async function runInterface(deps: Deps): Promise<number> {
  const model = await AppModel.create(deps);
  // Fullscreen until quit, like less or htop. The screen before it comes back afterwards.
  const instance = render(<App model={model} />, { exitOnCtrlC: false, alternateScreen: true });
  model.print(banner(VERSION), "accent");
  model.log("Type /help for commands.", "dim");
  void model.open();
  await instance.waitUntilExit();
  const { run } = model.getState();
  if (run.idledMs > 0 || run.cardsDropped > 0) console.log(describeTotals("This run", run));
  console.log(`Log: ${logFilePath(deps.paths.state)}`);
  return 0;
}
