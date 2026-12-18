import {
  loadSettings,
  parseAppId,
  type Settings,
  saveSettings,
  settingsPath,
} from "../config/settings.ts";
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

/** `blacklist|whitelist add|remove|list [appid…]`. */
export async function listCommand(
  deps: Deps,
  list: ListName,
  action: ListAction,
  args: string[],
): Promise<number> {
  const settings = await loadSettings(deps.paths.config);
  if (action === "list") {
    if (args.length > 0) throw new UsageError(`'${list} list' takes no app IDs`);
    const ids = settings[list];
    deps.out(
      ids.length === 0
        ? `The ${list} is empty.`
        : `${list} (${LIST_INFO[list]}): ${ids.join(", ")}`,
    );
    return 0;
  }

  if (args.length === 0) throw new UsageError(`'${list} ${action}' needs at least one app ID`);
  const ids = args.map((arg) => {
    const id = parseAppId(arg);
    if (id === null) throw new UsageError(`'${arg}' is not an app ID`);
    return id;
  });

  const current = new Set(settings[list]);
  for (const id of ids) {
    const had = current.has(id);
    if (action === "add") {
      current.add(id);
      deps.out(had ? `${id} is already on the ${list}.` : `Added ${id} to the ${list}.`);
    } else {
      current.delete(id);
      deps.out(had ? `Removed ${id} from the ${list}.` : `${id} was not on the ${list}.`);
    }
  }
  await saveSettings(deps.paths.config, { ...settings, [list]: [...current] } as Settings);
  return 0;
}

/** Shows the settings and where they are kept. */
export async function configCommand(deps: Deps): Promise<number> {
  const s = await loadSettings(deps.paths.config);
  const show = (ids: number[]) => (ids.length === 0 ? "(empty)" : ids.join(", "));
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
