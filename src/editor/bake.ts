// Town bake (v0.7, dev tool): draft designs for the scenario's great towns — every realm's
// capital, then the largest other towns — so the editor starts from something, not nothing.
// Each draft: 3–8 cells by population (the seat's lord's empty cells next to it, never next to
// another town), a layout that suits the site (river: ribbon, coast: compact), a wall around
// the part that stands at the scenario's start for walled-size towns and capitals, and the keep,
// cathedral and market where the generator put them. Hand-made designs are kept as they are.
//
// Pure (no DOM, no fs): scripts/bake-towns.mjs runs it in node; the editor could run it too.
import type { GameState } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import type { SubGrid } from "../sim/world/subcells";
import { designFormIssues, designId, type LandmarkDesign, type LayoutVariant, type TownDesign } from "../sim/world/townDesign";
import { designCasillas, designIssues } from "../sim/game/sprawl";
import { PEOPLE_PER_ROOF, WALLED_TIER, settlementTier } from "../sim/game/towns";
import { designGeoIssues, designToPlan, worldDesignGeo } from "../render/townDesign";
import { centroid, type TownPlan } from "../render/townPlan";
import { autoWall } from "./model";

export interface BakeEntry {
  id: string;
  name: string;
  capital: boolean;
  population: number;
  cells: number;
  variant: LayoutVariant;
  wall: boolean;
  landmarks: string[];
  warnings: string[];
}

export interface BakeResult {
  designs: TownDesign[];
  made: BakeEntry[];
  kept: string[];
  skipped: { name: string; why: string }[];
}

/** Cells a town of this many people spreads over (seat included). */
export function sprawlSize(population: number, capital: boolean): number {
  return Math.max(3, Math.min(8, Math.round(population / 800) + (capital ? 1 : 0)));
}

/**
 * Draft designs. `capitals` are world cells of realm capitals; `towns` how many of the largest
 * other towns to add. `keep` (hand-made designs) stay untouched and their cells are off limits.
 */
export function bakeTowns(state: GameState, tiles: WorldTiles, grid: SubGrid, capitals: number[], keep: TownDesign[], towns = 20): BakeResult {
  const geo = state.geo;
  const out: BakeResult = { designs: keep.slice(), made: [], kept: keep.map((d) => d.name ?? d.id), skipped: [] };
  const taken = new Set<number>();
  for (const d of keep) for (const c of designCasillas(state, d)) taken.add(c);
  const kept = new Set(keep.map((d) => d.cell));
  const townAt = (c: number) => state.counties[c]!.holdings.length > 0;

  // Candidates: capitals first (they claim cells first), then the largest other towns.
  const capSet = new Set(capitals.map((cell) => geo.cellCounty[cell]!).filter((c) => c >= 0));
  const others = state.counties
    .filter((c) => !capSet.has(c.id) && c.holdings.some((h) => h.kind !== "castle"))
    .sort((a, b) => b.population - a.population || a.id - b.id)
    .slice(0, towns)
    .map((c) => c.id);
  for (const c of [...capSet, ...others]) {
    const county = state.counties[c]!;
    const h = county.holdings.find((x) => x.kind !== "castle") ?? county.holdings[0];
    const name = h?.name ?? geo.counties[c]!.name;
    const cell = geo.counties[c]!.seat;
    if (!h) {
      out.skipped.push({ name, why: "no settlement at the seat" });
      continue;
    }
    if (kept.has(cell)) continue;
    if (taken.has(c)) {
      out.skipped.push({ name, why: "its cell is part of another town" });
      continue;
    }
    const capital = capSet.has(c);
    const d = draft(state, tiles, grid, c, capital, taken, townAt);
    const issues = [...designFormIssues(d.design), ...designIssues(state, d.design, out.designs), ...designGeoIssues(d.design, d.geo)];
    const errors = issues.filter((i) => i.level === "error");
    if (errors.length) {
      out.skipped.push({ name, why: errors.map((e) => e.msg).join("; ") });
      continue;
    }
    for (const x of designCasillas(state, d.design)) taken.add(x);
    out.designs.push(d.design);
    out.made.push({
      id: d.design.id,
      name,
      capital,
      population: Math.round(county.population),
      cells: d.design.cells.length,
      variant: d.design.variant ?? "radial",
      wall: !!d.design.wall,
      landmarks: d.design.landmarks.map((l) => l.kind),
      warnings: issues.filter((i) => i.level === "warning").map((i) => i.msg),
    });
  }
  out.designs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

function draft(state: GameState, tiles: WorldTiles, grid: SubGrid, c: number, capital: boolean, taken: Set<number>, townAt: (c: number) => boolean) {
  const geo = state.geo;
  const w = state.world;
  const county = state.counties[c]!;
  const cell = geo.counties[c]!.seat;
  const x = w.cx[cell]!, y = w.cy[cell]!;
  const owner = state.countyOwner[c]!;

  // Cells: the nearest of the lord's empty cells, grown outward from the seat, a cell clear of other towns.
  const want = sprawlSize(county.population, capital);
  const mine = [c];
  const inTown = new Set(mine);
  const ok = (n: number) =>
    !inTown.has(n) && !taken.has(n) && !townAt(n) && state.countyOwner[n] === owner &&
    geo.counties[n]!.neighbors.every((m) => m === c || inTown.has(m) || !townAt(m));
  while (mine.length < want) {
    let best = -1, bd = Infinity;
    for (const t of mine) for (const n of geo.counties[t]!.neighbors) {
      if (!ok(n)) continue;
      const s = geo.counties[n]!.seat;
      const dd = Math.hypot(w.cx[s]! - x, w.cy[s]! - y);
      if (dd < bd || (dd === bd && n < best)) [best, bd] = [n, dd];
    }
    if (best < 0) break;
    mine.push(best);
    inTown.add(best);
  }

  // Layout: along a river, tight on a coast, else the classic rings.
  const coast = nearWater(state, cell);
  const variant: LayoutVariant = coast ? "compact" : grid.riverNear(x, y, 0) ? "ribbon" : "radial";
  const kind = county.holdings[0]?.kind;
  const design: TownDesign = {
    v: 1,
    id: designId(cell),
    cell,
    seed: (cell * 7919 + 534) % 1_000_000_007,
    centre: [x, y],
    cells: mine.map((m) => geo.counties[m]!.seat),
    wards: [],
    roads: [],
    landmarks: [],
  };
  if (variant !== "radial") design.variant = variant;
  const g = worldDesignGeo(state, tiles, grid, c, x, y, kind);

  // Landmarks where the generator put them: the keep, the cathedral (great towns), the market.
  let plan = designToPlan(design, g);
  const marks: LandmarkDesign[] = [];
  const at = (i: number) => centroid(plan.patches[i]!.poly);
  const free = (i: number, ...not: number[]) => {
    const p = plan.patches[i]!;
    return i !== plan.plaza && !not.includes(i) && !p.water && !p.edge && p.ward !== "farm" && p.order >= 2 && p.order <= 10;
  };
  // A capital is its lord's seat: a keep, even where the generator drew none.
  let castle = plan.patches.findIndex((p) => p.ward === "castle");
  if (castle < 0 && capital) castle = plan.patches.findIndex((p, i) => free(i) && p.order >= 4);
  if (castle >= 0) marks.push({ kind: "keep", ...round(at(castle)) });
  const big = capital || kind === "temple" || county.population >= 4000;
  let cathedral = plan.patches.findIndex((p) => p.ward === "cathedral");
  if (cathedral < 0 && big) cathedral = plan.patches.findIndex((_, i) => free(i, castle));
  if (cathedral >= 0 && big) marks.push({ kind: "cathedral", ...round(at(cathedral)) });
  if (plan.plaza >= 0 && !plan.patches[plan.plaza]!.water) marks.push({ kind: "market", ...round(at(plan.plaza)) });
  design.landmarks = marks;
  plan = designToPlan(design, g);

  // The wall: around what stands at the start (and a little growth), gates where the roads leave.
  const expect = county.population * 1.5;
  if (capital || settlementTier(expect) >= WALLED_TIER) {
    const shown = shownWards(plan, expect);
    const wall = autoWall({ ...design, wards: shown.map((poly) => ({ poly, kind: "common" as const })) }, plan.roads.map((r) => [...r.pts, r.out.x, r.out.y]), 0.06);
    if (wall && wall.gates.length) design.wall = { ...wall, pts: wall.pts.map((v) => Math.round(v * 1e4) / 1e4), locked: true };
  }
  return { design, geo: g };
}

/** Patches holding the first buildings a town of `pop` people shows. */
function shownWards(plan: TownPlan, pop: number): number[][] {
  const n = Math.max(12, Math.round(pop / PEOPLE_PER_ROOF));
  const set = new Set(plan.buildings.slice(0, n).map((b) => b.patch));
  return [...set].sort((a, b) => a - b).map((i) => plan.patches[i]!.poly).filter((p) => p.length >= 6);
}

function nearWater(state: GameState, cell: number): boolean {
  const w = state.world;
  for (let k = w.nbOffset[cell]!; k < w.nbOffset[cell + 1]!; k++) if (w.water[w.nb[k]!]) return true;
  return false;
}

const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 });
