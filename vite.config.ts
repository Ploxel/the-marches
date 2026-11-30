import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  // Browser-only static bundle (v2.0 Browser Sandbox constraint — no server, no backend).
  // The game version goes into save files and the main menu.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
