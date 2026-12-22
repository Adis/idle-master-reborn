import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The window imports the core's message types from ../src.
  server: { fs: { allow: [".."] } },
  build: { outDir: "dist", target: "es2022" },
});
