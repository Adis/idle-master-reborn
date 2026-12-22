import { beforeEach } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost:5173/" });

// Each test starts on the first screen.
beforeEach(() => {
  if (GlobalRegistrator.isRegistered) window.location.hash = "";
});
