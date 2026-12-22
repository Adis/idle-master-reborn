import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import type { CoreStore, CoreView } from "./store.ts";

const CoreContext = createContext<CoreStore | null>(null);

export function CoreProvider({ store, children }: { store: CoreStore; children: ReactNode }) {
  return <CoreContext.Provider value={store}>{children}</CoreContext.Provider>;
}

export function useCoreStore(): CoreStore {
  const store = useContext(CoreContext);
  if (!store) throw new Error("useCoreStore needs a CoreProvider");
  return store;
}

export function useCore(): CoreView {
  const store = useCoreStore();
  return useSyncExternalStore(store.subscribe, store.getView);
}
