/**
 * Development only: runs the core (`idle-master serve --stdio`) and the Vite dev server,
 * and joins them with a WebSocket, so the window can be built in a normal browser before
 * the desktop shell exists. Never shipped.
 *
 * The bridge listens on 127.0.0.1 only, on a random port, and needs a random token that
 * only the Vite page gets. It uses your real Steam session and settings.
 */
import { join } from "node:path";
import { createBridge } from "./bridge.ts";

const repo = join(import.meta.dir, "..", "..");
const bridge = createBridge({
  command: ["bun", "run", join(repo, "src", "main.ts"), "serve", "--stdio"],
  allowedOrigins: ["http://localhost:5173", "http://127.0.0.1:5173"],
});
console.error(`Core bridge on 127.0.0.1:${bridge.port}`);

const vite = Bun.spawn(["bunx", "--bun", "vite", "--port", "5173", "--strictPort"], {
  cwd: join(import.meta.dir, ".."),
  env: { ...process.env, VITE_CORE_URL: bridge.url },
  stdio: ["inherit", "inherit", "inherit"],
});

const stop = async () => {
  vite.kill();
  await bridge.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await vite.exited;
await bridge.close();
