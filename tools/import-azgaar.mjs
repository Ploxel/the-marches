// Offline importer: Azgaar "Full" JSON export -> fixed world asset for The
// Marches (Phase 01.35). Takes physical geography only (heights, biomes,
// rivers, lakes, coasts); cultures, religions, states and provinces are
// ignored on purpose — the game simulates those dynamically.
//
// Usage: node tools/import-azgaar.mjs "<Full export>.json" public/world/<id>
//
// Output:
//   world.json   - metadata + per-cell arrays (the simulation's atomic units)
//   tiles.gzbin - per-tile layers at map-pixel resolution, for rendering:
//                  Uint16 cell index, Uint8 smoothed height, Uint8 river width
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { gzipSync } from "zlib";
import { createHash } from "crypto";

const [src, outDir] = process.argv.slice(2);
if (!src || !outDir) {
  console.error("usage: node tools/import-azgaar.mjs <full.json> <outDir>");
  process.exit(1);
}
const data = JSON.parse(readFileSync(src, "utf8"));
const W = data.info.width;
const H = data.info.height;
const cells = data.pack.cells;
const n = cells.length;
if (n > 65535) throw new Error("too many cells for Uint16 tile index");

// ---- per-cell arrays -------------------------------------------------------
const features = data.pack.features;
const cx = new Float32Array(n);
const cy = new Float32Array(n);
const out = { x: [], y: [], h: [], biome: [], area: [], water: [], lake: [], coast: [], river: [], flux: [], pop: [], nbOffset: [0], nb: [] };
for (let i = 0; i < n; i++) {
  const c = cells[i];
  cx[i] = c.p[0];
  cy[i] = c.p[1];
  const feature = features[c.f];
  const isLake = !!feature && feature.type === "lake";
  out.x.push(+c.p[0].toFixed(2));
  out.y.push(+c.p[1].toFixed(2));
  out.h.push(c.h);
  out.biome.push(c.biome);
  out.area.push(c.area);
  out.water.push(c.h < 20 ? 1 : 0);
  out.lake.push(isLake ? 1 : 0);
  // Azgaar t: 1 = land coastline, -1 = water coastline.
  out.coast.push(c.t === 1 || c.t === -1 ? 1 : 0);
  out.river.push(c.r || 0);
  out.flux.push(c.fl || 0);
  out.pop.push(+(c.pop || 0).toFixed(3));
  for (const j of c.c) if (j < n) out.nb.push(j);
  out.nbOffset.push(out.nb.length);
}

// ---- tile -> nearest cell (Azgaar pack cells are a Voronoi of their points)
const B = 8; // bucket size in px
const BW = Math.ceil(W / B);
const BH = Math.ceil(H / B);
const buckets = Array.from({ length: BW * BH }, () => []);
for (let i = 0; i < n; i++) {
  const bx = Math.min(BW - 1, Math.max(0, Math.floor(cx[i] / B)));
  const by = Math.min(BH - 1, Math.max(0, Math.floor(cy[i] / B)));
  buckets[by * BW + bx].push(i);
}
function nearest3(px, py) {
  const bx = Math.floor(px / B);
  const by = Math.floor(py / B);
  const best = [[-1, Infinity], [-1, Infinity], [-1, Infinity]];
  // Pack cells are sparse in deep ocean, so widen the search until found.
  for (let r = 1; r <= 60; r++) {
    for (let y = by - r; y <= by + r; y++) {
      for (let x = bx - r; x <= bx + r; x++) {
        if (x < 0 || y < 0 || x >= BW || y >= BH) continue;
        if (r > 1 && Math.abs(x - bx) < r && Math.abs(y - by) < r) continue; // ring only
        for (const i of buckets[y * BW + x]) {
          const d = (cx[i] - px) ** 2 + (cy[i] - py) ** 2;
          if (d < best[2][1]) {
            best[2] = [i, d];
            best.sort((a, b) => a[1] - b[1]);
          }
        }
      }
    }
    if (best[0][0] >= 0 && best[2][0] >= 0 && best[0][1] < (r * B) ** 2) break;
  }
  return best;
}

const tileCell = new Uint16Array(W * H);
const tileHeight = new Uint8Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const near = nearest3(x + 0.5, y + 0.5);
    const i0 = near[0][0];
    tileCell[y * W + x] = i0;
    // Smooth height: inverse-distance blend of the 3 nearest cells, but never
    // across the coastline (keeps shores crisp).
    const water0 = cells[i0].h < 20;
    let wsum = 0;
    let hsum = 0;
    for (const [i, d] of near) {
      if (i < 0 || (cells[i].h < 20) !== water0) continue;
      const w = 1 / (d + 1);
      wsum += w;
      hsum += cells[i].h * w;
    }
    tileHeight[y * W + x] = Math.round((hsum / wsum) * 2.5); // 0..250
  }
}

// ---- rivers: polylines through cell points, width from discharge ----------
const tileRiver = new Uint8Array(W * H);
function plot(x, y, w) {
  const r = Math.max(0, Math.floor((w - 1) / 2));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const k = py * W + px;
      if (tileCell[k] !== undefined && cells[tileCell[k]].h >= 20) tileRiver[k] = Math.max(tileRiver[k], w);
    }
  }
}
const riversOut = [];
for (const r of data.pack.rivers) {
  if (!r || !r.cells || r.cells.length < 2) continue;
  const width = Math.min(3, 1 + Math.floor(Math.log10(Math.max(1, r.discharge)) / 1.3));
  const pts = r.cells.filter((c) => c >= 0 && c < n).map((c) => [cx[c], cy[c]]);
  for (let k = 0; k + 1 < pts.length; k++) {
    const [x0, y0] = pts[k];
    const [x1, y1] = pts[k + 1];
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let s = 0; s <= steps; s++) plot(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, width);
  }
  riversOut.push({ name: r.name, discharge: r.discharge, cells: r.cells.filter((c) => c >= 0 && c < n) });
}

// ---- named features: oceans, islands, lakes (centroid by cell area) --------
const featureAcc = new Map();
for (let i = 0; i < n; i++) {
  const f = cells[i].f;
  const a = cells[i].area || 1;
  let acc = featureAcc.get(f);
  if (!acc) featureAcc.set(f, (acc = { x: 0, y: 0, w: 0 }));
  acc.x += cx[i] * a;
  acc.y += cy[i] * a;
  acc.w += a;
}
const featuresOut = [];
for (const f of features) {
  if (!f || !f.name) continue;
  const acc = featureAcc.get(f.i);
  if (!acc) continue;
  featuresOut.push({
    type: f.type, // ocean | island | lake
    group: f.group || f.subtype || "",
    name: f.name,
    cells: f.cells,
    x: +(acc.x / acc.w).toFixed(1),
    y: +(acc.y / acc.w).toFixed(1),
  });
}

// ---- write -------------------------------------------------------------------
mkdirSync(outDir, { recursive: true });
const tiles = Buffer.concat([Buffer.from(tileCell.buffer), Buffer.from(tileHeight.buffer), Buffer.from(tileRiver.buffer)]);
const gz = gzipSync(tiles, { level: 9 });
writeFileSync(`${outDir}/tiles.gzbin`, gz);
const world = {
  format: 1,
  name: data.info.mapName,
  source: `Azgaar FMG ${data.info.version}, seed ${data.info.seed}, exported ${data.info.exportedAt}`,
  width: W,
  height: H,
  kmPerTile: data.settings.distanceScale,
  populationRate: data.settings.populationRate,
  biomes: data.pack.biomes.map((b) => ({ name: b.name, habitability: b.habitability, cost: b.cost })),
  cells: out,
  rivers: riversOut,
  features: featuresOut,
  tilesSha256: createHash("sha256").update(tiles).digest("hex"),
};
const json = JSON.stringify(world);
writeFileSync(`${outDir}/world.json`, json);
console.log(`cells ${n}, tiles ${W}x${H}, tiles.gzbin ${(gz.length / 1e6).toFixed(2)} MB, world.json ${(json.length / 1e6).toFixed(2)} MB`);
console.log(`hash ${world.tilesSha256}`);
