// Town lab (v0.7): one plan for one site and settings — the same path the game takes
// (designInput → planTown → rasterizeTown), timed, with its stats and fingerprint.
import { designInput } from "../render/townDesign";
import { circumference, planTown, type TownPlan } from "../render/townPlan";
import { rasterizeTown, type TownRaster } from "../render/townGrid";
import { WALLED_TIER, roofsOf, settlementTier, townProfile } from "../sim/game/towns";
import { blankDesign, type LayoutVariant, type SeatKind, type TownDesign } from "../sim/world/townDesign";
import { planFingerprint, planStats, type PlanStats } from "./stats";
import type { Site } from "./terrain";

export interface LabSettings {
  seed: number;
  /** People the town is drawn at (sets how many lots show, and the wall). */
  pop: number;
  variant: LayoutVariant;
  seat?: SeatKind;
  rural: boolean;
  /** 0.5 = the generator's default fill. */
  density: number;
  /** Real sites: the seat's cell plus this many neighbouring cells (multi-cell town). */
  extraCells: number;
  /** Synthetic sites: how far the town may reach (tiles; 0 = a one-cell town). */
  reach: number;
}

export interface LabRun {
  plan: TownPlan;
  raster: TownRaster;
  planMs: number;
  rasterMs: number;
  /** Buildings standing at `pop` (the game's own count). */
  shown: number;
  /** The wall the game would draw (generated: around the first 60% of what stands). */
  wall: number[] | null;
  stats: PlanStats;
  hash: string;
  /** World cells the town covers (real sites). */
  cells: number[];
}

/** `design`: a baked design to draw (its own layout; only the seed is the lab's). */
export function runLab(site: Site, s: LabSettings, kmPerTile: number, design?: TownDesign): LabRun {
  let d: TownDesign;
  let cells: number[];
  if (design) {
    d = { ...(JSON.parse(JSON.stringify(design)) as TownDesign), seed: s.seed };
    cells = d.cells.slice();
  } else {
    d = blankDesign(site.cell ?? 0, site.x, site.y, s.seed);
    if (s.variant !== "radial") d.variant = s.variant;
    if (s.density !== 0.5) d.density = s.density;
    if (s.seat) d.holding = s.seat;
    if (s.rural) d.rural = true;
    cells = site.cell !== undefined ? nearestCells(site, s.extraCells) : [];
    if (cells.length > 1) d.cells = cells;
  }
  const input = designInput(d, site.geo);
  if (site.cell === undefined && s.reach > 0) input.reach = s.reach;
  const seat = d.holding;
  const rural = !!d.rural;
  const t0 = performance.now();
  const plan = planTown(input);
  const t1 = performance.now();
  if (d.wall && d.wall.pts.length >= 6) plan.wall = { pts: d.wall.pts.slice(), gates: d.wall.gates.slice() };
  if (d.landmarks.length) plan.landmarks = d.landmarks.map((l) => ({ ...l }));
  const raster = rasterizeTown(plan, site.isWaterSub);
  const t2 = performance.now();
  // As the game counts them (render/markers.ts): roofs of the town's profile, fewer in a fort.
  const fort = rural ? undefined : seat === "castle" || seat === "temple" ? seat : undefined;
  const shown = Math.floor(Math.min(plan.buildings.length, roofsOf(townProfile(s.pop, s.seed, seat))) * (fort === "castle" ? 0.4 : fort === "temple" ? 0.55 : 1));
  let wall: number[] | null = d.wall && d.wall.pts.length >= 6 ? d.wall.pts.slice() : null;
  if (!wall && !rural && !fort && settlementTier(s.pop) >= WALLED_TIER) {
    const set = new Set<number>();
    for (let k = 0; k < Math.floor(shown * 0.6); k++) set.add(plan.buildings[k]!.patch);
    wall = circumference(plan, set);
  }
  return { plan, raster, planMs: t1 - t0, rasterMs: t2 - t1, shown, wall, stats: planStats(plan, raster, shown, kmPerTile), hash: planFingerprint(plan), cells };
}

/** The seat's cell and its `extra` nearest land neighbours (then theirs), as the bake grows towns. */
function nearestCells(site: Site, extra: number): number[] {
  const info = site.geo.cellInfo;
  const seat = site.cell!;
  if (!info || extra <= 0) return [seat];
  const out = [seat];
  while (out.length < extra + 1) {
    let best = -1, bd = Infinity;
    for (const c of out) for (const n of info(c)?.nb ?? []) {
      if (out.includes(n)) continue;
      const i = info(n);
      if (!i) continue;
      const dd = Math.hypot(i.x - site.x, i.y - site.y);
      if (dd < bd || (dd === bd && n < best)) [best, bd] = [n, dd];
    }
    if (best < 0) break;
    out.push(best);
  }
  return out;
}
