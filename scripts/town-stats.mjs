// Town generator statistics without a browser (v0.7 town lab):
//   node scripts/town-stats.mjs [--seeds 100] [--pop 3000] [--baked] [--save file.json] [--compare file.json]
// Runs the generator on every synthetic site (and, with --baked, on every baked town of
// towns-534.json) for many seeds and prints averages in real units: lots, lot size, span,
// roads, lots the raster could not place, timings — and how many plans changed against a
// saved run (fingerprints), so a change to src/render/townPlan.ts can be judged by numbers.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createServer } from "vite";

const args = process.argv.slice(2);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const SEEDS = Number(opt("--seeds", 100));
const POP = Number(opt("--pop", 3000));
const DIR = "public/world/avantrere";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const load = (p) => vite.ssrLoadModule(p);
  const { runLab } = await load("/src/lab/run.ts");
  const { SYNTHETIC, syntheticSite } = await load("/src/lab/terrain.ts");
  const settings = { seed: 1, pop: POP, variant: "radial", rural: false, density: 0.5, extraCells: 0, reach: 0 };
  const groups = [];
  for (const kind of SYNTHETIC) groups.push({ name: kind, site: syntheticSite(kind, { roads: 4, riverWidth: 2 }), design: undefined, seeds: SEEDS, km: 4 });
  if (args.includes("--baked")) {
    const { buildWorld, decodeTiles } = await load("/src/sim/world/world.ts");
    const { SubGrid } = await load("/src/sim/world/subcells.ts");
    const { cellDesignGeo } = await load("/src/render/townDesign.ts");
    const { parseTownFile } = await load("/src/sim/world/townDesign.ts");
    const world = buildWorld(JSON.parse(readFileSync(`${DIR}/world.json`, "utf8")));
    const raw = gunzipSync(readFileSync(`${DIR}/tiles.gzbin`));
    const tiles = decodeTiles(world, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const grid = new SubGrid(world, tiles);
    for (const d of parseTownFile(JSON.parse(readFileSync(`${DIR}/towns-534.json`, "utf8"))).towns) {
      const site = { label: d.id, x: d.centre[0], y: d.centre[1], geo: cellDesignGeo(world, tiles, grid, d.cell, d.centre[0], d.centre[1], d.holding, !!d.rural), isWaterSub: (sx, sy) => grid.isWaterSub(sx, sy), cell: d.cell };
      groups.push({ name: `baked ${d.name ?? d.id}`, site, design: d, seeds: 1, km: world.kmPerTile, seed: d.seed });
    }
  }
  const out = {};
  const avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
  const rows = [];
  for (const g of groups) {
    const res = [];
    for (let i = 0; i < g.seeds; i++) {
      const seed = g.seed ?? 1 + i;
      const r = runLab(g.site, { ...settings, seed }, g.km, g.design);
      res.push({ seed, hash: r.hash, ms: r.planMs + r.rasterMs, ...r.stats });
    }
    out[g.name] = res;
    const a = (k) => avg(res.map((r) => r[k]));
    rows.push({ site: g.name, n: res.length, lots: a("lots"), shown: a("shown"), lotM: a("lotSideM"), spanKm: a("spanKm"), roadKm: a("roadKm"), unplaced: a("unplaced"), ms: a("ms"), msMax: Math.max(...res.map((r) => r.ms)) });
  }
  const f = (v, d = 1) => v.toFixed(d).padStart(8);
  console.log(`\nTown generator at ${POP} people, ${SEEDS} seeds per synthetic site (1 tile = 4 km, 1 subcell = 125 m)\n`);
  console.log("site".padEnd(26) + "    n    lots   shown   lot m  span km roads km unplaced  avg ms  max ms");
  for (const r of rows) console.log(r.site.slice(0, 25).padEnd(26) + String(r.n).padStart(5) + f(r.lots, 0) + f(r.shown, 0) + f(r.lotM, 0) + f(r.spanKm, 2) + f(r.roadKm) + f(r.unplaced, 2) + f(r.ms) + f(r.msMax));
  const cmp = opt("--compare");
  if (cmp) {
    const base = JSON.parse(readFileSync(cmp, "utf8"));
    console.log(`\nAgainst ${cmp}:`);
    for (const [name, res] of Object.entries(out)) {
      const b = base[name];
      if (!b) continue;
      const bh = new Map(b.map((r) => [r.seed, r]));
      const changed = res.filter((r) => bh.get(r.seed) && bh.get(r.seed).hash !== r.hash).length;
      const d = (k) => avg(res.map((r) => r[k])) - avg(b.map((r) => r[k]));
      console.log(`${name.slice(0, 25).padEnd(26)} ${changed ? `${changed}/${res.length} plans changed` : "identical"}${changed ? ` · lots ${d("lots").toFixed(1)} · lot m ${d("lotSideM").toFixed(1)} · span ${d("spanKm").toFixed(2)} km · unplaced ${d("unplaced").toFixed(2)}` : ""} · ms ${d("ms").toFixed(2)}`);
    }
  }
  const save = opt("--save");
  if (save) {
    writeFileSync(save, JSON.stringify(out));
    console.log(`\nSaved to ${save}.`);
  }
} finally {
  await vite.close();
}
