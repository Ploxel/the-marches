// Town lab (v0.7): numbers about a plan, in real units, and a fingerprint to tell plans apart.
// Pure: the lab page and scripts/town-stats.mjs both use it.
import { SUB } from "../sim/world/subcells";
import { polyArea, type TownPlan } from "../render/townPlan";
import { EMPTY_CELL, ROAD_CELL, type TownRaster } from "../render/townGrid";

export interface PlanStats {
  /** Wards (patches) and those with lots in them. */
  wards: number;
  builtWards: number;
  lots: number;
  /** Lots shown at the population asked for, and of those how many front a main road. */
  shown: number;
  onRoad: number;
  /** Lots the subcell raster could not place (no dry free subcell under them). */
  unplaced: number;
  /** Lot size, metres: median side (√area) and median area. */
  lotSideM: number;
  lotAreaM2: number;
  /** Extent of the shown town, km: widest span; built-up area, km². */
  spanKm: number;
  builtKm2: number;
  /** Main roads inside the plan, km. */
  roadKm: number;
  /** Subcells: road, built, per lot (median). */
  roadSubcells: number;
  builtSubcells: number;
  subcellsPerLot: number;
}

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = a.slice().sort((p, q) => p - q);
  return s[s.length >> 1]!;
};

/** Stats of a plan as the game would show it at `shown` buildings. `kmPerTile` from the world (4 in Avantrère). */
export function planStats(plan: TownPlan, raster: TownRaster, shown: number, kmPerTile: number): PlanStats {
  const m = kmPerTile * 1000; // metres per tile
  const bs = plan.buildings.slice(0, Math.min(shown, plan.buildings.length));
  const built = new Set(plan.buildings.map((b) => b.patch));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of bs) {
    x0 = Math.min(x0, b.x);
    x1 = Math.max(x1, b.x);
    y0 = Math.min(y0, b.y);
    y1 = Math.max(y1, b.y);
  }
  const shownPatches = new Set(bs.map((b) => b.patch));
  let builtArea = 0;
  for (const p of shownPatches) builtArea += Math.abs(polyArea(plan.patches[p]!.poly));
  let roadTiles = 0;
  for (const r of plan.roads) for (let k = 0; k + 3 < r.pts.length; k += 2) roadTiles += Math.hypot(r.pts[k + 2]! - r.pts[k]!, r.pts[k + 3]! - r.pts[k + 1]!);
  let roadSub = 0, builtSub = 0;
  for (let q = 0; q < raster.cells.length; q++) {
    const v = raster.cells[q]!;
    if (v === ROAD_CELL) roadSub++;
    else if (v !== EMPTY_CELL) builtSub++;
  }
  const areas = bs.map((b) => Math.abs(b.area) * m * m);
  return {
    wards: plan.patches.length,
    builtWards: built.size,
    lots: plan.buildings.length,
    shown: bs.length,
    onRoad: bs.filter((b) => b.onRoad).length,
    unplaced: raster.building.filter((c) => c.length === 0).length,
    lotSideM: Math.round(Math.sqrt(median(areas))),
    lotAreaM2: Math.round(median(areas)),
    spanKm: bs.length ? +(Math.max(x1 - x0, y1 - y0) * kmPerTile).toFixed(2) : 0,
    builtKm2: +(builtArea * kmPerTile * kmPerTile).toFixed(2),
    roadKm: +(roadTiles * kmPerTile).toFixed(1),
    roadSubcells: roadSub,
    builtSubcells: builtSub,
    subcellsPerLot: median(raster.building.slice(0, bs.length).map((c) => c.length / 2)),
  };
}

/** Metres per subcell. */
export const subcellMetres = (kmPerTile: number) => (kmPerTile * 1000) / SUB;

/** Fingerprint of a plan (FNV-1a over its geometry, rounded to 1e-6 tiles): equal plans, equal hashes. */
export function planFingerprint(plan: TownPlan): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    const n = Math.round(v * 1e6) | 0;
    for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((n >>> (k * 8)) & 0xff), 16777619);
  };
  for (const p of plan.patches) {
    for (const v of p.poly) mix(v);
    mix(p.ward.length);
  }
  for (const b of plan.buildings) for (const v of b.poly) mix(v);
  for (const r of plan.roads) for (const v of r.pts) mix(v);
  if (plan.wall) for (const v of plan.wall.pts) mix(v);
  return (h >>> 0).toString(16).padStart(8, "0");
}
