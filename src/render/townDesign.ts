// Town designs → town plans (v0.7). A design (sim/world/townDesign.ts) steers the
// generator (townPlan.ts): locked wards stay exactly as drawn, landmarks force their
// wards, designed roads and walls replace the generated ones, and a town spread over
// several cells builds only inside them. Same design, same plan — byte for byte.
// Pure geometry: no Pixi, testable in node.
import { TOWN_SCALE, convexParts, planTown, pointInPoly, type LockedWard, type PlanInput, type TownPlan } from "./townPlan";
import { designId, type SeatKind, type TownDesign, type WardDesign } from "../sim/world/townDesign";
import type { GameState } from "../sim/game/types";
import { neighborsOf, type World, type WorldTiles } from "../sim/world/world";
import type { SubGrid } from "../sim/world/subcells";

/** What the world offers a design (the same inputs a generated town gets). */
export interface DesignGeo {
  isLand: (x: number, y: number) => boolean;
  isCrossable?: (x: number, y: number) => boolean;
  /** Directions (radians) and lengths (tiles) of the ways to neighbouring places. */
  roads: { a: number; len: number }[];
  scale: number;
  seat?: SeatKind;
  rural?: boolean;
  /** Centre (tiles) and neighbouring world cells of a world cell (for multi-cell towns). */
  cellInfo?: (cell: number) => { x: number; y: number; nb: number[] } | null;
}

/** What the world offers a town at a county seat: dry ground, crossable ground, ways to the neighbours. */
export function worldDesignGeo(state: GameState, tiles: WorldTiles, grid: SubGrid, county: number, x: number, y: number, seat?: SeatKind, rural = false): DesignGeo {
  return cellDesignGeo(state.world, tiles, grid, state.geo.counties[county]!.seat, x, y, seat, rural);
}

/**
 * The same from the world alone (no game): a casilla is one land cell, its neighbours the land cells
 * around it. The town lab uses this; the game reaches it through worldDesignGeo.
 */
export function cellDesignGeo(w: World, tiles: WorldTiles, grid: SubGrid, cell: number, x: number, y: number, seat?: SeatKind, rural = false): DesignGeo {
  // Roads head for the neighbouring land cells' centres: geography, so the plan never shifts.
  const nbs = Array.from(neighborsOf(w, cell)).filter((n) => !w.water[n]).sort((p, q) => p - q);
  const roads = nbs.map((s) => {
    const tx = w.cx[s]!, ty = w.cy[s]!;
    return { a: Math.atan2(ty - y, tx - x), len: Math.hypot(tx - x, ty - y) };
  }).sort((p, q) => p.len - q.len);
  const geo: DesignGeo = {
    // Houses keep out of rivers (subcell exact); main roads may cross them on bridges.
    isLand: (px, py) => !grid.isWaterAt(px, py),
    isCrossable: (px, py) => {
      const tx = Math.floor(px), ty = Math.floor(py);
      if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height) return false;
      return !w.water[tiles.cell[ty * w.width + tx]!];
    },
    roads,
    scale: TOWN_SCALE,
    cellInfo: (c) => (c >= 0 && c < w.cellCount && !w.water[c] ? { x: w.cx[c]!, y: w.cy[c]!, nb: Array.from(neighborsOf(w, c)).filter((n) => !w.water[n]) } : null),
  };
  if (seat) geo.seat = seat;
  if (rural) geo.rural = true;
  return geo;
}

/** The world cell a point belongs to among `cells` and their neighbours: nearest cell centre. */
function insideCells(cells: number[], info: NonNullable<DesignGeo["cellInfo"]>): ((x: number, y: number) => boolean) | undefined {
  const mine = new Set(cells);
  const cand = new Set(cells);
  for (const c of cells) for (const nb of info(c)?.nb ?? []) cand.add(nb);
  const pts: { x: number; y: number; in: boolean }[] = [];
  for (const c of [...cand].sort((a, b) => a - b)) {
    const i = info(c);
    if (i) pts.push({ x: i.x, y: i.y, in: mine.has(c) });
  }
  if (!pts.length) return undefined;
  return (x, y) => {
    let best = pts[0]!, bd = Infinity;
    for (const p of pts) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) [best, bd] = [p, d];
    }
    return best.in;
  };
}

/** How far the built area must reach for a design's cells (tiles from the centre). */
export function designReach(d: TownDesign, info: NonNullable<DesignGeo["cellInfo"]>): number {
  let reach = 0;
  for (const c of d.cells) {
    const i = info(c);
    if (!i) continue;
    // A cell's own radius: about half the way to its neighbours' centres.
    const nbs = i.nb.map(info).filter((q): q is NonNullable<typeof q> => !!q);
    const half = nbs.length ? nbs.reduce((s, q) => s + Math.hypot(q.x - i.x, q.y - i.y), 0) / nbs.length / 2 : 2;
    reach = Math.max(reach, Math.hypot(i.x - d.centre[0], i.y - d.centre[1]) + half);
  }
  return reach;
}

/** The generator's inputs for a design. */
export function designInput(d: TownDesign, geo: DesignGeo): PlanInput {
  const locked: LockedWard[] = [];
  d.wards.forEach((w, i) => {
    if (!w.locked) return;
    for (const poly of convexParts(w.poly)) {
      const l: LockedWard = { poly, kind: w.kind, ward: i };
      if (w.density !== undefined) l.density = w.density;
      if (w.guild) l.guild = w.guild;
      locked.push(l);
    }
  });
  const input: PlanInput = {
    seed: d.seed,
    x: d.centre[0],
    y: d.centre[1],
    roads: geo.roads,
    isLand: geo.isLand,
    scale: geo.scale,
  };
  if (geo.isCrossable) input.isCrossable = geo.isCrossable;
  const seat = d.holding ?? geo.seat;
  if (seat) input.seat = seat;
  if (geo.rural || d.rural) input.rural = true;
  if (d.variant) input.variant = d.variant;
  if (d.density !== undefined) input.density = d.density;
  if (locked.length) input.locked = locked;
  const marks = d.landmarks.filter((l) => l.kind === "keep" || l.kind === "cathedral" || l.kind === "market");
  if (marks.length) input.marks = marks.map((l) => ({ kind: l.kind, x: l.x, y: l.y }));
  if (d.roads.length) input.roadLines = d.roads.map((r) => ({ pts: r.pts, main: r.main }));
  // A town over several cells builds inside them only, out to the farthest.
  if (d.cells.length > 1 && geo.cellInfo) {
    const inside = insideCells(d.cells, geo.cellInfo);
    if (inside) input.inside = inside;
    input.reach = designReach(d, geo.cellInfo);
  }
  return input;
}

/** The plan of a design: the generator fills what the design leaves open. */
export function designToPlan(d: TownDesign, geo: DesignGeo): TownPlan {
  const plan = planTown(designInput(d, geo));
  if (d.wall && d.wall.pts.length >= 6) plan.wall = { pts: d.wall.pts.slice(), gates: d.wall.gates.slice() };
  if (d.landmarks.length) plan.landmarks = d.landmarks.map((l) => ({ ...l }));
  return plan;
}

/** A plan captured as a design to start editing from. `lockAll` freezes every ward and road as it is. */
export function planToDesign(
  plan: TownPlan,
  meta: { cell: number; seed: number; cells?: number[]; name?: string; holding?: SeatKind; variant?: TownDesign["variant"]; wall?: { pts: number[]; gates: number[] } },
  lockAll = false,
): TownDesign {
  const wards: WardDesign[] = [];
  for (const p of plan.patches) {
    if (p.edge || p.water || p.ward === "farm" || p.poly.length < 6) continue;
    const w: WardDesign = { poly: p.poly.slice(), kind: p.ward };
    if (p.guild) w.guild = p.guild;
    if (p.density !== undefined) w.density = p.density;
    if (lockAll || p.locked !== undefined) w.locked = true;
    wards.push(w);
  }
  const d: TownDesign = {
    v: 1,
    id: designId(meta.cell),
    cell: meta.cell,
    seed: meta.seed,
    centre: [plan.x, plan.y],
    cells: meta.cells?.length ? meta.cells.slice() : [meta.cell],
    wards,
    roads: lockAll ? plan.roads.map((r) => ({ pts: r.pts.slice(), main: !r.minor, locked: true })) : [],
    landmarks: (plan.landmarks ?? []).map((l) => ({ ...l })),
  };
  if (meta.name) d.name = meta.name;
  if (meta.holding) d.holding = meta.holding;
  if (meta.variant) d.variant = meta.variant;
  const wall = plan.wall ?? meta.wall;
  if (wall && (lockAll || plan.wall)) d.wall = { pts: wall.pts.slice(), gates: wall.gates.slice(), ...(lockAll ? { locked: true } : {}) };
  return d;
}

/** Checks that need the world's water: wards over water (clipped, so a warning), roads off land, plan overlap. */
export function designGeoIssues(d: TownDesign, geo: Pick<DesignGeo, "isLand" | "isCrossable">): import("../sim/world/townDesign").DesignIssue[] {
  const out: import("../sim/world/townDesign").DesignIssue[] = [];
  const crossable = geo.isCrossable ?? geo.isLand;
  d.wards.forEach((w, i) => {
    if (!w.locked) return;
    let wet = 0, n = 0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < w.poly.length; k += 2) {
      x0 = Math.min(x0, w.poly[k]!);
      x1 = Math.max(x1, w.poly[k]!);
      y0 = Math.min(y0, w.poly[k + 1]!);
      y1 = Math.max(y1, w.poly[k + 1]!);
    }
    for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
      const x = x0 + ((a + 0.5) / 8) * (x1 - x0), y = y0 + ((b + 0.5) / 8) * (y1 - y0);
      if (!pointInPoly(w.poly, x, y)) continue;
      n++;
      if (!geo.isLand(x, y)) wet++;
    }
    if (n && wet === n) out.push({ level: "warning", msg: `Ward ${i} (${w.kind}) lies all on water: nothing will be built.` });
    else if (wet) out.push({ level: "warning", msg: `Ward ${i} (${w.kind}) is ${Math.round((100 * wet) / n)} % water (no lot stands on water).` });
  });
  d.roads.forEach((r, i) => {
    for (let k = 0; k + 3 < r.pts.length; k += 2) {
      for (let t = 0.1; t < 1; t += 0.2) {
        const x = r.pts[k]! + (r.pts[k + 2]! - r.pts[k]!) * t, y = r.pts[k + 1]! + (r.pts[k + 3]! - r.pts[k + 1]!) * t;
        if (!crossable(x, y)) {
          out.push({ level: "warning", msg: `Road ${i} runs over the sea or a lake (only rivers get bridges).` });
          return;
        }
      }
    }
  });
  return out;
}
