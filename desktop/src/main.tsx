import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CoreProvider } from "./core/context.tsx";
import { CoreStore } from "./core/store.ts";
import { inTauri } from "./core/tauri-transport.ts";
import { type Transport, WebSocketTransport } from "./core/transport.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("No #root element");

async function transport(): Promise<Transport | null> {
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
    return new TauriTransport({ invoke, listen });
  }
  const url = import.meta.env.VITE_CORE_URL as string | undefined;
  return url ? new WebSocketTransport(url) : null;
}

const chosen = await transport();
if (!chosen) {
  root.textContent = "Start the window with `bun run dev` in desktop/, so it can reach the idler.";
} else {
  const store = new CoreStore(chosen);
  createRoot(root).render(
    <StrictMode>
      <CoreProvider store={store}>
        <App />
      </CoreProvider>
    </StrictMode>,
  );
}
