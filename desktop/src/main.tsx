import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CoreProvider } from "./core/context.tsx";
import { CoreStore } from "./core/store.ts";
import { WebSocketTransport } from "./core/transport.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";

const url = import.meta.env.VITE_CORE_URL as string | undefined;
const root = document.getElementById("root");
if (!root) throw new Error("No #root element");

if (!url) {
  root.textContent = "Start the window with `bun run dev` in desktop/, so it can reach the idler.";
} else {
  const store = new CoreStore(new WebSocketTransport(url));
  createRoot(root).render(
    <StrictMode>
      <CoreProvider store={store}>
        <App />
      </CoreProvider>
    </StrictMode>,
  );
}
