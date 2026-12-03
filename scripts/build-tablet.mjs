// Single-page build for the claude.ai artifact viewer (play on a tablet).
// The viewer serves one HTML page plus data files: so the JS is bundled into
// one file and inlined, the font comes from Google Fonts, and the packed tiles
// ship as base64 text (raw binaries are not served). Output: dist-tablet/.
//   node scripts/build-tablet.mjs
import { build } from "vite";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const tmp = join(root, "dist-tablet/.vite");
const out = join(root, "dist-tablet");
rmSync(out, { recursive: true, force: true });
await build({
  root,
  base: "./",
  logLevel: "warn",
  publicDir: false,
  build: { outDir: tmp, emptyOutDir: true, chunkSizeWarningLimit: 4000, rolldownOptions: { output: { codeSplitting: false } } },
});
let html = readFileSync(join(tmp, "index.html"), "utf8");
const jsName = readdirSync(join(tmp, "assets")).find((f) => f.endsWith(".js"));
const js = readFileSync(join(tmp, "assets", jsName), "utf8");
if (js.includes("</script")) throw new Error("bundle contains </script");
html = html
  .replace(/<!doctype html>\s*<html[^>]*>\s*<head>/i, "")
  .replace(/<meta charset="UTF-8" \/>\s*/, "")
  .replace(/<meta name="viewport"[^>]*>\s*/, "")
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>\s*/, "")
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">\s*/, "")
  .replace("<title>The Marches</title>", '<title>The Marches</title>\n    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Marcellus+SC&display=swap">')
  .replace(/<\/head>\s*<body>/, "")
  .replace(/<\/body>\s*<\/html>\s*$/, "");
html = `${html.trim()}\n<script type="module">\n${js}\n</script>\n`;
writeFileSync(join(out, "the-marches.html"), html);
const world = join(root, "public/world/avantrere");
mkdirSync(join(out, "world/avantrere"), { recursive: true });
copyFileSync(join(world, "world.json"), join(out, "world/avantrere/world.json"));
copyFileSync(join(world, "kingdoms-534.json"), join(out, "world/avantrere/kingdoms-534.json")); // v0.6 scenario
if (existsSync(join(world, "towns-534.json"))) copyFileSync(join(world, "towns-534.json"), join(out, "world/avantrere/towns-534.json")); // v0.7 baked towns
writeFileSync(join(out, "world/avantrere/tiles.gz.b64.txt"), readFileSync(join(world, "tiles.gzbin")).toString("base64"));
// Logo and icons (served as image files next to the page).
mkdirSync(join(out, "brand"), { recursive: true });
for (const f of readdirSync(join(root, "public/brand"))) copyFileSync(join(root, "public/brand", f), join(out, "brand", f));
// Main menu theme (audio-only MP4).
mkdirSync(join(out, "audio"), { recursive: true });
for (const f of readdirSync(join(root, "public/audio"))) copyFileSync(join(root, "public/audio", f), join(out, "audio", f));
// v0.5 icons (all groups).
for (const g of readdirSync(join(root, "public/icons"))) {
  mkdirSync(join(out, "icons", g), { recursive: true });
  for (const f of readdirSync(join(root, "public/icons", g))) copyFileSync(join(root, "public/icons", g, f), join(out, "icons", g, f));
}
// The town lab (dev page) as one more single-file page, reading the same world files.
rmSync(tmp, { recursive: true, force: true });
await build({
  root,
  base: "./",
  logLevel: "warn",
  publicDir: false,
  build: { outDir: tmp, emptyOutDir: true, chunkSizeWarningLimit: 4000, rolldownOptions: { input: join(root, "town-lab.html"), output: { codeSplitting: false } } },
});
let lab = readFileSync(join(tmp, "town-lab.html"), "utf8");
const labJs = readFileSync(join(tmp, "assets", readdirSync(join(tmp, "assets")).find((f) => f.endsWith(".js"))), "utf8");
if (labJs.includes("</script")) throw new Error("lab bundle contains </script");
lab = lab
  .replace(/<!doctype html>\s*<html[^>]*>\s*<head>/i, "")
  .replace(/<meta charset="UTF-8" \/>\s*/, "")
  .replace(/<meta name="viewport"[^>]*>\s*/, "")
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>\s*/, "")
  .replace(/<\/head>\s*<body>/, "")
  .replace(/<\/body>\s*<\/html>\s*$/, "");
// Keep UTF-8 explicit: the lab's text has ·, →, × and m².
lab = `<meta charset="utf-8">\n${lab.trim()}\n<script type="module">\n${labJs}\n</script>\n`;
writeFileSync(join(out, "town-lab.html"), lab);
rmSync(tmp, { recursive: true, force: true });
console.log(`dist-tablet/the-marches.html ${(html.length / 1024).toFixed(0)} KB · town-lab.html ${(lab.length / 1024).toFixed(0)} KB`);
