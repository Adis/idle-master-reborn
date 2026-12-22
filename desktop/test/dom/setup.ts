// Runs before the DOM tests only (see package.json). The bridge tests in test/node need
// Bun's own fetch, WebSocket and Response, which this replaces.
import { beforeEach } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost:5173/" });

// Each test starts on the first screen.
beforeEach(() => {
  window.location.hash = "";
});
