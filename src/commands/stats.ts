import { describeTotals, loadStats } from "../stats/stats.ts";
import type { Deps } from "./deps.ts";

export async function statsCommand(deps: Deps): Promise<number> {
  const { allTime } = await loadStats(deps.paths.state);
  if (allTime.runs === 0) {
    deps.out("No statistics yet. They start with your first `idle-master idle`.");
    return 0;
  }
  deps.out(
    describeTotals(`All time (${allTime.runs} run${allTime.runs === 1 ? "" : "s"})`, allTime),
  );
  return 0;
}
