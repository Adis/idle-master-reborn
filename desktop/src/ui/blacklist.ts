import { useCore, useCoreStore } from "../core/context.tsx";
import { plural } from "./format.ts";
import { useToast } from "./toasts.tsx";

/** Blacklists games and offers Undo, which takes back only the games this added. */
export function useBlacklist(): {
  add: (appIds: number[]) => void;
  remove: (appId: number) => void;
} {
  const store = useCoreStore();
  const { state } = useCore();
  const toast = useToast();
  const current = () => store.getView().state?.settings.blacklist ?? [];
  const save = (appIds: Iterable<number>) =>
    store.send({ type: "setList", list: "blacklist", appIds: [...new Set(appIds)] });

  const nameOf = (appId: number) =>
    state?.knownGames.find((g) => g.appId === appId)?.name ??
    state?.lastScan?.find((g) => g.appId === appId)?.name ??
    `App ${appId}`;

  return {
    add(appIds) {
      const before = current();
      const added = [...new Set(appIds)].filter((id) => !before.includes(id));
      if (added.length === 0) return;
      save([...before, ...added]);
      toast({
        icon: "block",
        text:
          added.length === 1
            ? `${nameOf(added[0] ?? 0)} blacklisted. It won't be idled.`
            : `${plural(added.length, "game")} blacklisted.`,
        action: {
          label: "Undo",
          run: () => save(current().filter((id) => !added.includes(id))),
        },
      });
    },
    remove(appId) {
      save(current().filter((id) => id !== appId));
    },
  };
}
