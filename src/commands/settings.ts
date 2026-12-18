import { loadSettings, type Settings, saveSettings, settingsPath } from "../config/settings.ts";
import { describeAppIds, loadKnownGames, resolveAppIds } from "../idle/known-games.ts";
import type { Deps } from "./deps.ts";

export type ListName = "blacklist" | "whitelist";
export const LIST_ACTIONS = ["add", "remove", "list"] as const;
export type ListAction = (typeof LIST_ACTIONS)[number];

const LIST_INFO: Record<ListName, string> = {
  blacklist: "never idled",
  whitelist: "idled in whitelist mode",
};

export class UsageError extends Error {
  override name = "UsageError";
}

/** `blacklist|whitelist add|remove|list [appid… | name]`. */
export async function listCommand(
  deps: Deps,
  list: ListName,
  action: ListAction,
  args: string[],
): Promise<number> {
  const settings = await loadSettings(deps.paths.config);
  const known = await loadKnownGames(deps.paths.state);
  if (action === "list") {
    if (args.length > 0) throw new UsageError(`'${list} list' takes no app IDs`);
    const ids = settings[list];
    deps.out(
      ids.length === 0
        ? `The ${list} is empty.`
        : `${list} (${LIST_INFO[list]}): ${describeAppIds(ids, known)}`,
    );
    return 0;
  }

  if (args.length === 0) {
    throw new UsageError(`'${list} ${action}' needs app IDs or a game name`);
  }
  const onList = new Set(settings[list]);
  const resolved = resolveAppIds(
    args,
    action === "remove" ? known.filter((g) => onList.has(g.appId)) : known,
  );
  if ("error" in resolved) {
    deps.out(resolved.error);
    return 1;
  }

  const current = new Set(settings[list]);
  for (const id of resolved.ids) {
    const had = current.has(id);
    const what = describeAppIds([id], known);
    if (action === "add") {
      current.add(id);
      deps.out(had ? `${what} is already on the ${list}.` : `Added ${what} to the ${list}.`);
    } else {
      current.delete(id);
      deps.out(had ? `Removed ${what} from the ${list}.` : `${what} was not on the ${list}.`);
    }
  }
  await saveSettings(deps.paths.config, { ...settings, [list]: [...current] } as Settings);
  return 0;
}

/** Shows the settings and where they are kept. */
export async function configCommand(deps: Deps): Promise<number> {
  const s = await loadSettings(deps.paths.config);
  const known = await loadKnownGames(deps.paths.state);
  const show = (ids: number[]) => (ids.length === 0 ? "(empty)" : describeAppIds(ids, known));
  deps.out(`Settings file: ${settingsPath(deps.paths.config)}`);
  deps.out("");
  deps.out(`mode       ${s.mode}`);
  deps.out(`sort       ${s.sort}`);
  deps.out(`maxGames   ${s.maxGames}`);
  deps.out(`blacklist  ${show(s.blacklist)}`);
  deps.out(`whitelist  ${show(s.whitelist)}`);
  deps.out(`skipPrivateGames  ${s.skipPrivateGames}`);
  deps.out("");
  deps.out(
    "Edit the file to change mode, sort, maxGames or skipPrivateGames. Use the blacklist and whitelist commands for the lists.",
  );
  return 0;
}
