import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

/** Dev server only (v0.7 town editor): POST /__towns534 writes the baked towns file into the repo. */
function townsSave(): Plugin {
  return {
    name: "marches-towns-save",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__towns534", (req, res) => {
        if (req.method !== "POST") return void ((res.statusCode = 405), res.end("POST only"));
        let body = "";
        req.on("data", (c: Buffer) => (body += c.toString("utf8")));
        req.on("end", () => {
          try {
            const json = JSON.parse(body) as { v?: unknown; towns?: unknown };
            if (json.v !== 1 || !Array.isArray(json.towns)) throw new Error("not a v1 towns file");
            writeFileSync(new URL("./public/world/avantrere/towns-534.json", import.meta.url), body.endsWith("\n") ? body : body + "\n");
            res.end("ok");
          } catch (e) {
            res.statusCode = 400;
            res.end((e as Error).message);
          }
        });
      });
    },
  };
}

export default defineConfig({
  // Browser-only static bundle (v2.0 Browser Sandbox constraint — no server, no backend).
  // The game version goes into save files and the main menu.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [townsSave()],
});
