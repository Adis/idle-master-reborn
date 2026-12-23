import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mirrorLiveRegions } from "./core/announce.ts";
import { CoreProvider } from "./core/context.tsx";
import { type Shell, ShellProvider, tauriShell } from "./core/shell.tsx";
import { CoreStore } from "./core/store.ts";
import { inTauri } from "./core/tauri-transport.ts";
import { type Transport, WebSocketTransport } from "./core/transport.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("No #root element");

async function connect(): Promise<{ transport: Transport | null; shell: Shell | null }> {
  if (inTauri()) {
    const [{ invoke }, { listen }, { openUrl }, { TauriTransport }] = await Promise.all([
      import("@tauri-apps/api/core"),
      import("@tauri-apps/api/event"),
      import("@tauri-apps/plugin-opener"),
      import("./core/tauri-transport.ts"),
    ]);
    // The app window can't follow links to the web; Steam pages open in the browser.
    document.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href^='https://']");
      if (!(link instanceof HTMLAnchorElement)) return;
      event.preventDefault();
      void openUrl(link.href);
    });
    if (navigator.userAgent.includes("Linux")) {
      mirrorLiveRegions(document.body, (text) => {
        void invoke("announce", { text }).catch(() => {});
      });
    }
    return { transport: new TauriTransport({ invoke, listen }), shell: tauriShell(invoke) };
  }
  const url = import.meta.env.VITE_CORE_URL as string | undefined;
  return { transport: url ? new WebSocketTransport(url) : null, shell: null };
}

const { transport, shell } = await connect();
if (!transport) {
  root.textContent = "Start the window with `bun run dev` in desktop/, so it can reach the idler.";
} else {
  const store = new CoreStore(transport);
  createRoot(root).render(
    <StrictMode>
      <ShellProvider shell={shell}>
        <CoreProvider store={store}>
          <App />
        </CoreProvider>
      </ShellProvider>
    </StrictMode>,
  );
}
