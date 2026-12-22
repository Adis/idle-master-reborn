import { createContext, type ReactNode, useContext } from "react";

/** Settings of this computer, which only the desktop app has. */
export interface ShellPrefs {
  closeToTray: boolean;
  startWithSystem: boolean;
  notifyDrops: boolean;
}

export type ShellPrefKey = keyof ShellPrefs;

/** What the desktop shell offers the window. In a browser there is none. */
export interface Shell {
  getPrefs(): Promise<ShellPrefs>;
  /** Changes one setting and answers with all of them as they now are. */
  setPref(key: ShellPrefKey, value: boolean): Promise<ShellPrefs>;
}

const ShellContext = createContext<Shell | null>(null);

export function ShellProvider({ shell, children }: { shell: Shell | null; children: ReactNode }) {
  return <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>;
}

export function useShell(): Shell | null {
  return useContext(ShellContext);
}

/** The desktop shell, through Tauri's invoke. */
export function tauriShell(
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>,
): Shell {
  return {
    getPrefs: () => invoke<ShellPrefs>("prefs_get"),
    setPref: (key, value) => invoke<ShellPrefs>("prefs_set", { key, value }),
  };
}
