// Draft the 534 scenario's great towns into public/world/avantrere/towns-534.json (v0.7):
//   node scripts/bake-towns.mjs [--towns 20] [--force] [--dry]
// Capitals of every realm, then the largest other towns: 3–8 cells by population, a layout
// for the site, walls and landmarks. Hand-made designs already in the file are kept unless
// --force. --dry prints the report without writing. Loads the TypeScript through Vite.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createServer } from "vite";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? Number(args[args.indexOf(f) + 1]) : d);
const DIR = "public/world/avantrere";
const FILE = `${DIR}/towns-534.json`;

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const load = (p) => vite.ssrLoadModule(p);
  const { buildWorld, decodeTiles } = await load("/src/sim/world/world.ts");
  const { SubGrid } = await load("/src/sim/world/subcells.ts");
  const { createGame } = await load("/src/sim/game/createGame.ts");
  const { parseTownFile, serializeTownFile } = await load("/src/sim/world/townDesign.ts");
  const { bakeTowns } = await load("/src/editor/bake.ts");

  const world = buildWorld(JSON.parse(readFileSync(`${DIR}/world.json`, "utf8")));
  const raw = gunzipSync(readFileSync(`${DIR}/tiles.gzbin`));
  const tiles = decodeTiles(world, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const data = JSON.parse(readFileSync(`${DIR}/kingdoms-534.json`, "utf8"));
  let keep = [];
  try {
    const parsed = parseTownFile(JSON.parse(readFileSync(FILE, "utf8")));
    for (const w of parsed.warnings) console.warn(`towns-534.json: ${w}`);
    keep = flag("--force") ? [] : parsed.towns;
  } catch {
    /* no file yet */
  }
  const state = createGame(world, { seed: 534, tiles, scenario: data });
  const grid = new SubGrid(world, tiles);
  const capitals = [...new Set(data.realms.map((r) => r.capital).filter((c) => c >= 0))];
  const t0 = performance.now();
  const res = bakeTowns(state, tiles, grid, capitals, keep, opt("--towns", 20));
  const ms = performance.now() - t0;

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\nBaked ${res.made.length} towns in ${(ms / 1000).toFixed(1)} s; kept ${res.kept.length} hand-made (${res.kept.join(", ") || "none"}); skipped ${res.skipped.length}.\n`);
  for (const m of res.made) {
    console.log(`${pad(m.name, 16)} ${m.capital ? "capital" : "town   "} ${pad(m.population, 5)} people  ${m.cells} cells  ${pad(m.variant, 7)} ${m.wall ? "wall" : "    "}  ${m.landmarks.join(",")}${m.warnings.length ? `  (${m.warnings.length} warning${m.warnings.length > 1 ? "s" : ""}: ${m.warnings[0]})` : ""}`);
  }
  for (const s of res.skipped) console.log(`SKIPPED ${s.name}: ${s.why}`);
  if (flag("--dry")) console.log("\n--dry: nothing written.");
  else {
    writeFileSync(FILE, serializeTownFile(res.designs));
    console.log(`\nWrote ${res.designs.length} designs to ${FILE}.`);
  }
} finally {
  await vite.close();
}
